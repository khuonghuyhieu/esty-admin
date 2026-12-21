import { Body, Controller, Get, HttpCode, Param, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { PoolClient } from 'pg';
import { AppError } from '../app-foundation/application/errors.js';
import { record, uuid } from '../app-foundation/application/validation.js';
import { AppAuthGuard, requestContext, type AppRequest } from '../app-foundation/transport/auth-guard.js';
import type { Schema } from './configuration.js';
import { FulfillmentRepository } from './repository.js';
import { catalogRevision, extraName, snapshotNumber } from './design-snapshot.js';
import { importDesigns } from './design-import.js';

type Catalog = Schema['FulfillmentDesignCatalog'];
type Design = Schema['FulfillmentDesign'];
function check(ok: unknown): asserts ok { if (!ok) throw new AppError('invalid_request'); }
function conflict(): never { throw new AppError('revision_conflict'); }
function literal(value: unknown, max = 2048) {
  check(typeof value === 'string' && value.length && value.length <= 2 * max && value.isWellFormed()
    && !value.includes('\0') && [...value].length <= max);
  return value;
}
function name(value: unknown) {
  check(typeof value === 'string' && !/\p{Cc}/u.test(value));
  return literal(value.trim(),120);
}
function link(value: unknown) {
  const raw = literal(value);
  check(/^https:\/\/[^/?#@]+(?:[/?#]|$)/i.test(raw) && !/[\s\\\p{Cc}]/u.test(raw));
  const url = URL.parse(raw);
  check(url && !url.username && !url.password);
  return raw;
}
function extraLinks(value: unknown) {
  check(Array.isArray(value) && value.length <= 50);
  const names = new Set<string>();
  return value.map(entry => {
    const item = record(entry,['name','url']);
    const name = extraName(item.name);
    check(!names.has(name));
    names.add(name);
    return {name,url:link(item.url)};
  });
}
export function designImportInput(body: unknown): Schema['FulfillmentDesignImport'] {
  const input = record(body,['mode','rows','expectedRevision'],['mode','rows']);
  const { mode,rows } = input;
  check(mode === 'preview' || mode === 'apply');
  check(Object.hasOwn(input,'expectedRevision') === (mode === 'apply'));
  check(Array.isArray(rows) && rows.length >= 1 && rows.length <= 500);
  const seen = new Set<number>();
  return {
    mode,expectedRevision:mode === 'apply' ? snapshotNumber(input.expectedRevision) : undefined,
    rows:rows.map(item => {
      const fields = record(item,['row','catalog','code','name','designUrl','mockupUrl','extraUrls'],['row','catalog','code']);
      const { row,catalog,code,designUrl,mockupUrl,extraUrls } = fields;
      check(typeof row === 'number' && Number.isInteger(row) && row >= 2 && row <= 5001 && !seen.has(row));
      seen.add(row);
      return {
        row,catalog:name(catalog),code:literal(code),
        name:fields.name === undefined ? undefined : name(fields.name),
        designUrl:designUrl === undefined ? undefined : link(designUrl),
        mockupUrl:mockupUrl === undefined ? undefined : link(mockupUrl),
        extraUrls:extraUrls === undefined ? undefined : extraLinks(extraUrls),
      };
    }),
  };
}
function omitEmptyExtras(row: Design) {
  if (!row.extraUrls?.length) delete row.extraUrls;
  return row;
}
function expected(current: number | undefined, value: number) {
  if (current === undefined && value) throw new AppError('not_found');
  if ((current ?? 0) !== value || value === 2147483647) conflict();
}
const catalogFields = `c.id,c.name,c.archived,c.revision,
  (SELECT count(*)::int FROM app_private.designs d WHERE d.workspace_id=c.workspace_id AND d.catalog_id=c.id AND NOT d.archived) AS "activeDesignCount"`;
const designFields = `id,catalog_id AS "catalogId",code,name,design_url AS "designUrl",mockup_url AS "mockupUrl",extra_urls AS "extraUrls",archived,revision`;
async function parent(client: PoolClient, workspace: string, id: string) {
  const row = (await client.query<Catalog>(`SELECT ${catalogFields} FROM app_private.design_catalogs c WHERE c.workspace_id=$1 AND c.id=$2`,[workspace,id])).rows[0];
  if (!row) throw new AppError('not_found');
  return row;
}
async function advance(client: PoolClient, workspace: string) {
  const result = await client.query(`INSERT INTO app_private.design_catalog_state AS s(workspace_id,revision) VALUES($1,1)
    ON CONFLICT(workspace_id) DO UPDATE SET revision=s.revision+1 WHERE s.revision<2147483647`,[workspace]);
  if (!result.rowCount) conflict();
}

@Controller('v1/app/fulfillment')
@UseGuards(AppAuthGuard)
export class DesignCatalogController {
  constructor(private readonly repo: FulfillmentRepository) {}

  @Get('design-catalogs')
  catalogs(@Req() req: AppRequest,@Query() query: unknown) { return this.page(req,query,'catalogs'); }
  @Get('design-catalogs/:id/designs')
  designs(@Req() req: AppRequest,@Query() query: unknown,@Param('id') id: string) { return this.page(req,query,'designs',uuid(id)); }
  @Get('design-assets')
  assets(@Req() req: AppRequest,@Query() query: unknown) { return this.page(req,query,'assets'); }

  private page(req: AppRequest, query: unknown, kind: 'catalogs'|'designs'|'assets', id?: string) {
    const { identity,signal } = requestContext(req), workspace = this.repo.workspaceId;
    const input = record(query,kind === 'assets' ? ['limit','cursor','revision'] : ['limit','cursor','status','q'],[]);
    const { limit = '25',status = 'all',cursor } = input;
    check(typeof limit === 'string' && /^[1-9]\d?$/.test(limit) && Number(limit) <= 50);
    check(status === 'all' || status === 'active' || status === 'archived');
    const q = input.q === undefined ? '' : literal(input.q);
    return this.repo.transaction(identity,signal,async client => {
      const revision = await catalogRevision(client,workspace);
      if (input.revision !== undefined) {
        check(typeof input.revision === 'string' && /^(0|[1-9]\d{0,9})$/.test(input.revision));
        if (snapshotNumber(Number(input.revision)) !== revision) conflict();
      }
      const token = (key: string, rev: number) => {
        const digest = createHash('sha256').update(JSON.stringify([workspace,kind,id,status,q,key,rev])).digest('base64url');
        return Buffer.from(`${key}:${rev}:${digest}`).toString('base64url');
      };
      let after: string | null = null;
      if (cursor !== undefined) {
        const [key,rev] = Buffer.from(literal(cursor),'base64url').toString().split(':');
        after = uuid(key);
        check(cursor === token(after,snapshotNumber(Number(rev))));
        if (Number(rev) !== revision) conflict();
      }
      if (id) await parent(client,workspace,id);
      const params = [workspace,after,Number(limit)+1,status === 'all' ? null : status === 'archived',q];
      const filter = `workspace_id=$1 AND ($2::uuid IS NULL OR id>$2) AND ($4::boolean IS NULL OR archived=$4)`;
      const rows = kind === 'assets' ? (await client.query<Design>(`SELECT d.id,d.code,d.design_url AS "designUrl",d.mockup_url AS "mockupUrl",d.extra_urls AS "extraUrls"
        FROM app_private.designs d JOIN app_private.design_catalogs c ON (c.workspace_id,c.id)=(d.workspace_id,d.catalog_id)
        WHERE d.workspace_id=$1 AND NOT d.archived AND NOT c.archived AND ($2::uuid IS NULL OR d.id>$2) ORDER BY d.id LIMIT $3`,params.slice(0,3))).rows
        : kind === 'catalogs' ? (await client.query<Catalog>(`SELECT ${catalogFields} FROM app_private.design_catalogs c
          WHERE ${filter} AND strpos(lower(name),lower($5))>0 ORDER BY id LIMIT $3`,params)).rows
        : (await client.query<Design>(`SELECT ${designFields} FROM app_private.designs WHERE ${filter} AND catalog_id=$6
          AND (strpos(lower(code),lower($5))>0 OR strpos(lower(name),lower($5))>0) ORDER BY id LIMIT $3`,[...params,id])).rows;
      const items = [];
      let bytes = 512;
      for (const row of rows) {
        if ('code' in row) omitEmptyExtras(row);
        const item = kind === 'assets' && 'code' in row
          ? { code:row.code,designUrl:row.designUrl,mockupUrl:row.mockupUrl,extraUrls:row.extraUrls } : row;
        bytes += Buffer.byteLength(JSON.stringify(item))+1;
        if (items.length === Number(limit) || bytes > 512*1024) break;
        items.push(item);
      }
      return { items,revision,nextCursor:items.length < rows.length ? token(rows[items.length-1]!.id,revision) : null };
    });
  }

  @Post('design-catalogs/import')
  @HttpCode(200)
  importDesigns(@Req() req: AppRequest,@Body() body: unknown) {
    const { identity,signal } = requestContext(req), workspace = this.repo.workspaceId;
    const input = designImportInput(body);
    return this.repo.transaction(identity,signal,async client => {
      const result = await importDesigns(client,workspace,input);
      if (result.applied && (result.created || result.updated)) {
        await advance(client,workspace);
        result.revision++;
      }
      return result;
    });
  }

  @Put('design-catalogs/:id')
  saveCatalog(@Req() req: AppRequest,@Param('id') key: string,@Body() body: unknown) {
    const { identity,signal } = requestContext(req), workspace = this.repo.workspaceId, id = uuid(key);
    const input = record(body,['name','archived','expectedRevision']);
    const title = name(input.name), rev = snapshotNumber(input.expectedRevision);
    check(typeof input.archived === 'boolean');
    return this.repo.transaction(identity,signal,async client => {
      const current = (await client.query<{revision:number}>('SELECT revision FROM app_private.design_catalogs WHERE workspace_id=$1 AND id=$2',[workspace,id])).rows[0];
      expected(current?.revision,rev);
      await client.query(current ? `UPDATE app_private.design_catalogs SET name=$3,archived=$4,revision=revision+1 WHERE workspace_id=$1 AND id=$2`
        : `INSERT INTO app_private.design_catalogs(workspace_id,id,name,archived,revision) VALUES($1,$2,$3,$4,1)`,[workspace,id,title,input.archived]);
      await advance(client,workspace);
      return parent(client,workspace,id);
    });
  }

  @Put('design-catalogs/:id/designs/:designId')
  saveDesign(@Req() req: AppRequest,@Param('id') key: string,@Param('designId') designKey: string,@Body() body: unknown) {
    const { identity,signal } = requestContext(req), workspace = this.repo.workspaceId, id = uuid(designKey), catalog = uuid(key);
    const required = ['expectedRevision','expectedCatalogRevision','name','archived','code','designUrl','mockupUrl'];
    const input = record(body,[...required,'extraUrls'],required);
    const extras = input.extraUrls === undefined ? null : JSON.stringify(extraLinks(input.extraUrls));
    const rev = snapshotNumber(input.expectedRevision), parentRev = snapshotNumber(input.expectedCatalogRevision);
    check(parentRev && typeof input.archived === 'boolean');
    const code = literal(input.code), title = input.name === null ? null : name(input.name);
    const design = link(input.designUrl), mockup = input.mockupUrl === null ? null : link(input.mockupUrl);
    return this.repo.transaction(identity,signal,async client => {
      const owner = await parent(client,workspace,catalog);
      if (owner.archived || owner.revision !== parentRev) conflict();
      const current = (await client.query<{revision:number;catalog_id:string}>('SELECT revision,catalog_id FROM app_private.designs WHERE workspace_id=$1 AND id=$2',[workspace,id])).rows[0];
      if (current && current.catalog_id !== catalog) throw new AppError('not_found');
      expected(current?.revision,rev);
      if ((await client.query(`SELECT 1 FROM app_private.designs WHERE workspace_id=$1 AND id<>$2
        AND app_private.design_code_digest(code)=app_private.design_code_digest($3) AND code=$3`,[workspace,id,code])).rowCount) conflict();
      const result = await client.query<Design>(current ? `UPDATE app_private.designs SET code=$4,name=$5,design_url=$6,mockup_url=$7,archived=$8,
        extra_urls=COALESCE($9::jsonb,extra_urls),revision=revision+1
        WHERE workspace_id=$1 AND id=$2 AND catalog_id=$3 RETURNING ${designFields}`
        : `INSERT INTO app_private.designs(workspace_id,id,catalog_id,code,name,design_url,mockup_url,archived,extra_urls,revision)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8,COALESCE($9::jsonb,'[]'::jsonb),1) RETURNING ${designFields}`,
        [workspace,id,catalog,code,title,design,mockup,input.archived,extras]);
      await advance(client,workspace);
      return omitEmptyExtras(result.rows[0]!);
    });
  }
}
