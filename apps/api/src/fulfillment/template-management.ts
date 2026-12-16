import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import type { VerifiedIdentity } from '../app-foundation/adapters/auth-verifier.js';
import { AppError } from '../app-foundation/application/errors.js';
import { displayName, uuid, revision as positiveRevision } from '../app-foundation/application/validation.js';
import { revision } from './configuration.js';
import type { Definition } from './definitions.js';
import { isBpSeed, ordinaryVersionSql } from './order-bp.js';
import { normalizedDefinition, renderExample, renderSample, type XlsxRenderer } from './management-definition.js';
import type { FulfillmentRepository } from './repository.js';
import { advanceRouting, managementInput } from './supplier-management.js';
import { canPublishTemplate, diffTemplateDraft, templateDigest } from './template-versions.js';

interface DraftRow {
  template_id: string; supplier_id: string; current_version_id: string | null;
  base_version_id: string | null; revision: number; digest: string;
  definition: { mappingsConfirmed: true; definition: Definition };
}

// The workspace lock is held throughout. Never interpret a bare pre-existing definition as confirmed.
async function currentDraft(client: PoolClient, workspaceId: string, draftId: string, expected: number) {
  const row = (await client.query<DraftRow>(`SELECT d.template_id,d.base_version_id,d.definition,d.digest,d.revision,
      t.current_version_id,t.supplier_id FROM app_private.supplier_template_drafts d
    JOIN app_private.supplier_templates t ON (t.workspace_id,t.id)=(d.workspace_id,d.template_id)
    WHERE d.workspace_id=$1 AND d.id=$2 FOR UPDATE OF d,t`,[workspaceId,draftId])).rows[0];
  if (!row) throw new AppError('not_found');
  if (row.revision !== expected || row.base_version_id !== row.current_version_id
    || row.definition.mappingsConfirmed !== true) throw new AppError('revision_conflict');
  const compiled = normalizedDefinition(row.definition.definition,draftId);
  if (templateDigest(compiled.definition) !== row.digest) throw new AppError('revision_conflict');
  return { workspaceId,draftId,revision:row.revision,digest:row.digest,baseVersionId:row.base_version_id,
    currentVersionId:row.current_version_id,templateId:row.template_id,supplierId:row.supplier_id,
    mappingsConfirmed:row.definition.mappingsConfirmed,...compiled };
}

export class TemplateManagement {
  constructor(private readonly repo: FulfillmentRepository, private readonly xlsx?: XlsxRenderer) {}

  downloadExample(identity: VerifiedIdentity, body: unknown, signal: AbortSignal) {
    const input = managementInput(body,['definition']);
    return this.repo.transaction(identity,signal,async () => renderExample(input.definition,this.xlsx));
  }

  saveVersion(identity: VerifiedIdentity, supplierId: string, templateId: string, body: unknown, signal: AbortSignal) {
    const workspace = this.repo.workspaceId, owner = uuid(supplierId), id = uuid(templateId);
    const keys = ['expectedRevision','baseVersionId','definition'];
    const input = managementInput(body,[...keys,'name'],keys);
    const expected = revision(input.expectedRevision);
    const base = input.baseVersionId === null ? null : uuid(input.baseVersionId);
    const name = input.name === undefined ? null : displayName(input.name);
    return this.repo.transaction(identity,signal,async client => {
      // The repository lock serializes default naming and the first BP save across distinct IDs.
      const supplier = (await client.query<{ builtin_bp:boolean }>(`SELECT builtin_bp FROM app_private.suppliers
        WHERE workspace_id=$1 AND id=$2`,[workspace,owner])).rows[0];
      if (!supplier) throw new AppError('not_found');
      const { definition } = normalizedDefinition(input.definition,id);
      const versionId = randomUUID(), digest = templateDigest(definition);
      if (expected === 0) {
        if (base !== null) throw new AppError('revision_conflict');
        const created = await client.query(`INSERT INTO app_private.supplier_templates(workspace_id,supplier_id,id,name,active)
          SELECT $1,$2,$3,coalesce($4::text,'Template ' || (count(*)+1)),true
          FROM app_private.supplier_templates t
          LEFT JOIN app_private.supplier_versions v ON (v.workspace_id,v.id)=(t.workspace_id,t.current_version_id)
          WHERE t.workspace_id=$1 AND t.supplier_id=$2
          HAVING NOT $5::boolean OR NOT coalesce(bool_or(NOT (${ordinaryVersionSql})),false)
          ON CONFLICT DO NOTHING`,[workspace,owner,id,name,supplier.builtin_bp]);
        if (!created.rowCount) throw new AppError('revision_conflict');
      } else {
        const current = await client.query(`SELECT id FROM app_private.supplier_templates
          WHERE workspace_id=$1 AND supplier_id=$2 AND id=$3 AND revision=$4
          AND current_version_id IS NOT DISTINCT FROM $5::uuid FOR UPDATE`,[workspace,owner,id,expected,base]);
        if (!current.rowCount) throw new AppError('revision_conflict');
      }
      await client.query(`INSERT INTO app_private.supplier_versions(workspace_id,id,supplier_id,template_id,definition,digest)
        VALUES($1,$2,$3,$4,$5,$6)`,[workspace,versionId,owner,id,definition,digest]);
      await client.query(`UPDATE app_private.supplier_templates SET current_version_id=$3,revision=$4,
        name=coalesce($5,name),active=true WHERE workspace_id=$1 AND id=$2`,[workspace,id,versionId,expected+1,name]);
      await advanceRouting(client,workspace,owner,id);
      return { versionId,digest,revision:expected+1 };
    });
  }

  saveDraft(identity: VerifiedIdentity, templateId: string, body: unknown, signal: AbortSignal) {
    const workspace = this.repo.workspaceId, id = uuid(templateId);
    const input = managementInput(body,['expectedRevision','baseVersionId','definition','mappingsConfirmed']);
    const expected = revision(input.expectedRevision), base = input.baseVersionId === null ? null : uuid(input.baseVersionId);
    if (input.mappingsConfirmed !== true) throw new AppError('invalid_request');
    return this.repo.transaction(identity,signal,async client => {
      const template = (await client.query<{ builtin_bp: boolean; current_version_id: string | null; definition: Definition | null }>(`
        SELECT s.builtin_bp,t.current_version_id,v.definition FROM app_private.supplier_templates t
        JOIN app_private.suppliers s ON (s.workspace_id,s.id)=(t.workspace_id,t.supplier_id)
        LEFT JOIN app_private.supplier_versions v ON (v.workspace_id,v.id)=(t.workspace_id,t.current_version_id)
        WHERE t.workspace_id=$1 AND t.id=$2 FOR UPDATE OF t`,[workspace,id])).rows[0];
      if (!template) throw new AppError('not_found');
      if (template.current_version_id !== base) throw new AppError('revision_conflict');
      // Schema seven retains prior drafts for receipt FKs. Each new current pointer starts a fresh draft.
      const drafts = await client.query<{ id: string; revision: number }>(`SELECT id,revision FROM app_private.supplier_template_drafts
        WHERE workspace_id=$1 AND template_id=$2 AND base_version_id IS NOT DISTINCT FROM $3::uuid LIMIT 2 FOR UPDATE`,[workspace,id,base]);
      const prior = drafts.rows[0];
      if (drafts.rows.length > 1 || (prior?.revision ?? 0) !== expected) throw new AppError('revision_conflict');
      const draftId = prior?.id ?? randomUUID();
      const { definition } = normalizedDefinition(input.definition,draftId);
      const unconfigured = isBpSeed(template.definition,template.builtin_bp)
        || template.definition?.columns.some(column => column.map.op === 'bpDefault');
      const priorDefinition = unconfigured ? null : template.definition;
      const digest = templateDigest(definition), diff = diffTemplateDraft(priorDefinition,definition);
      const document = { mappingsConfirmed:true,definition };
      if (prior) {
        await client.query(`UPDATE app_private.supplier_template_drafts SET definition=$3,digest=$4,revision=revision+1
          WHERE workspace_id=$1 AND id=$2`,[workspace,draftId,document,digest]);
      } else {
        await client.query(`INSERT INTO app_private.supplier_template_drafts(workspace_id,id,template_id,base_version_id,revision,definition,digest)
          VALUES($1,$2,$3,$4,1,$5,$6)`,[workspace,draftId,id,base,document,digest]);
      }
      return { draftId,revision:expected+1,digest,issues:[],diff };
    });
  }

  testDraft(identity: VerifiedIdentity, draftId: string, body: unknown, signal: AbortSignal) {
    const workspace = this.repo.workspaceId, id = uuid(draftId);
    const input = managementInput(body,['expectedRevision','sample','sampleValues'],['expectedRevision','sample']);
    const expected = positiveRevision(input.expectedRevision);
    if (input.sample !== 'synthetic-order') throw new AppError('invalid_request');
    return this.repo.transaction(identity,signal,async client => {
      const draft = await currentDraft(client,workspace,id,expected);
      const attachment = renderSample(id,draft,input.sampleValues,this.xlsx);
      const testReceipt = randomUUID();
      await client.query(`INSERT INTO app_private.supplier_test_receipts(workspace_id,id,draft_id,actor_id,revision,digest)
        VALUES($1,$2,$3,$4,$5,$6)`,[workspace,testReceipt,id,identity.userId,expected,draft.digest]);
      return { ...attachment,testReceipt };
    });
  }

  publish(identity: VerifiedIdentity, draftId: string, body: unknown, signal: AbortSignal) {
    const workspace = this.repo.workspaceId, id = uuid(draftId);
    const input = managementInput(body,['expectedRevision','expectedCurrentVersionId','testReceipt','acknowledgeDownload','acceptDiff']);
    if (input.acknowledgeDownload !== true || input.acceptDiff !== true) throw new AppError('invalid_request');
    const request = { expectedRevision:positiveRevision(input.expectedRevision),testReceipt:uuid(input.testReceipt),
      expectedCurrentVersionId:input.expectedCurrentVersionId === null ? null : uuid(input.expectedCurrentVersionId),
      acknowledgeDownload:input.acknowledgeDownload,acceptDiff:input.acceptDiff };
    return this.repo.transaction(identity,signal,async client => {
      const draft = await currentDraft(client,workspace,id,request.expectedRevision);
      const receipt = (await client.query<{ workspaceId:string; draftId:string; actorId:string; id:string; digest:string; revision:number }>(`
        SELECT workspace_id AS "workspaceId",draft_id AS "draftId",actor_id AS "actorId",id,digest,revision
        FROM app_private.supplier_test_receipts WHERE workspace_id=$1 AND id=$2`,[workspace,request.testReceipt])).rows[0];
      if (!canPublishTemplate(draft,draft.currentVersionId,identity.userId,receipt ?? null,request)) throw new AppError('revision_conflict');
      const versionId = randomUUID();
      await client.query(`INSERT INTO app_private.supplier_versions(workspace_id,id,supplier_id,template_id,definition,digest,test_receipt_id)
        VALUES($1,$2,$3,$4,$5,$6,$7)`,[workspace,versionId,draft.supplierId,draft.templateId,draft.definition,draft.digest,request.testReceipt]);
      const saved = await client.query<{ revision:number }>(`UPDATE app_private.supplier_templates SET current_version_id=$3,active=true,revision=revision+1
        WHERE workspace_id=$1 AND id=$2 RETURNING revision`,[workspace,draft.templateId,versionId]);
      await advanceRouting(client,workspace,draft.supplierId,draft.templateId);
      return { versionId,digest:draft.digest,revision:saved.rows[0]!.revision };
    });
  }
}
