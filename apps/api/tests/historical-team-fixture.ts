import { cp, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { TestContext } from 'node:test';
import { migrationManifest } from '../src/generated/migrations.js';
import { assertTeamTransitionManifest } from '../src/config/schema-transition.js';
import type * as ConfigModule from '../src/config/config.js';
import type * as SchemaModule from '../src/config/schema-transition.js';

export async function historicalTeamRuntime(t: TestContext) {
  const manifest=migrationManifest.slice(0,5);
  assertTeamTransitionManifest(manifest);
  const root=await mkdtemp(join(tmpdir(),'esty-historical-team-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  await mkdir(join(root,'src/config'),{recursive:true});await mkdir(join(root,'src/generated'),{recursive:true});
  await mkdir(join(root,'config'));
  await writeFile(join(root,'package.json'),'{"type":"module"}\n');
  for(const file of ['config.js','activation-config.js','schema-transition.js'])
    await cp(new URL(`../src/config/${file}`,import.meta.url),join(root,'src/config',file));
  await cp(new URL('../config/hosted-target.example.json',import.meta.url),join(root,'config/hosted-target.example.json'));
  await writeFile(join(root,'src/generated/migrations.js'),`export const migrationManifest=${JSON.stringify(manifest)};export const expectedMigrations=migrationManifest.map(row=>row.name);\n`);
  // Test an isolated historical generated-manifest module, not the current six-entry singleton.
  const config:typeof ConfigModule=await import(pathToFileURL(join(root,'src/config/config.js')).href);
  const schema:typeof SchemaModule=await import(pathToFileURL(join(root,'src/config/schema-transition.js')).href);
  return {...config,...schema,names:manifest.map(row=>row.name)};
}
