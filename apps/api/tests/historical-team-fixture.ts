import { cp, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { TestContext } from 'node:test';
import { NestFactory } from '@nestjs/core';
import { migrationManifest } from '../src/generated/migrations.js';
import { extraUrlsTransition } from '../src/config/fulfillment-transition.mjs';
import { assertTeamTransitionManifest } from '../src/config/schema-transition.js';
import type * as ConfigModule from '../src/config/config.js';
import type * as SchemaModule from '../src/config/schema-transition.js';

export async function historicalTeamRuntime(t: TestContext, application = false, count: 5 | 6 | 7 | 9 | 12 = 5) {
  const manifest = count === 12 ? [...migrationManifest, extraUrlsTransition.migration] : migrationManifest.slice(0, count);
  assertTeamTransitionManifest(manifest.slice(0,5));
  const root=await mkdtemp(join(tmpdir(),'esty-historical-team-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  await mkdir(join(root,'src/config'),{recursive:true});await mkdir(join(root,'src/generated'),{recursive:true});
  await mkdir(join(root,'config'));
  await writeFile(join(root,'package.json'),'{"type":"module"}\n');
  if (application) {
    await cp(new URL('../src/', import.meta.url), join(root, 'src'), { recursive: true });
    await symlink(fileURLToPath(new URL('../../../../node_modules', import.meta.url)), join(root, 'node_modules'), 'dir');
    await symlink(fileURLToPath(new URL('../../node_modules', import.meta.url)), join(root, 'src/node_modules'), 'dir');
  } else {
    for(const file of ['config.js','activation-config.js','schema-transition.js','fulfillment-transition.mjs'])
      await cp(new URL(`../src/config/${file}`,import.meta.url),join(root,'src/config',file));
  }
  await cp(new URL('../config/hosted-target.example.json',import.meta.url),join(root,'config/hosted-target.example.json'));
  await writeFile(join(root,'src/generated/migrations.js'),`export const migrationManifest=${JSON.stringify(manifest)};export const expectedMigrations=migrationManifest.map(row=>row.name);\n`);
  // Load an isolated historical manifest without mutating the current runtime singleton.
  const config:typeof ConfigModule=await import(pathToFileURL(join(root,'src/config/config.js')).href);
  const schema:typeof SchemaModule=await import(pathToFileURL(join(root,'src/config/schema-transition.js')).href);
  if (count === 6) schema.assertSupplierBridgeManifest();
  return {...config,...schema,names:manifest.map(row=>row.name),
    async createApplication(input: ConfigModule.ApiConfig) {
      if (!application) throw new Error('Historical application closure was not requested.');
      const runtime: typeof import('../src/app.js') = await import(pathToFileURL(join(root, 'src/app.js')).href);
      const app = await NestFactory.create(runtime.createApplicationModule(input), { logger: false, abortOnError: false });
      runtime.configureApplication(app, input);
      return app;
    },
  };
}
