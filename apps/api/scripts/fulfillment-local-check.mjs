import { execFileSync, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';

if (process.versions.node.split('.')[0] !== '24') throw new Error('Use approved Node24.');
const args = process.argv.slice(2);
// The catalog upgrade suite owns its disposable native PG17 cluster, not a Docker fixture.
if (args.length === 1 && args[0] === '--catalog-upgrade') {
  const result = spawnSync(process.execPath, ['--test', 'apps/api/build/tests/catalog-upgrade.test.js'], {
    cwd: fileURLToPath(new URL('../../../', import.meta.url)), stdio: 'inherit', timeout: 180000,
  });
  process.exit(result.status ?? 1);
}
const lanes = new Map([
  [undefined, ['fulfillment']],
  ['--etsy-file', ['fulfillment']],
  ['--supplier-managed', ['supplier-managed']],
  ['--supplier-maintenance', ['supplier-maintenance','supplier-access','supplier-writers']],
  ['--supplier-release', ['supplier-release']],
  ['--fulfillment-operation-store', ['fulfillment-operation-store']],
]);
const tests = lanes.get(args[0]);
if (!tests || args.length > 1) throw new Error('Use at most one of --etsy-file, --supplier-managed, --supplier-maintenance, --supplier-release, --catalog-upgrade, --fulfillment-operation-store.');
const managed = args[0] === '--supplier-managed';
const bootstrap = managed ? 'supabase_admin' : 'postgres';
const isolated = args.length === 1 && !managed && args[0] !== '--supplier-maintenance';
const pgPort = isolated ? 55446 : 55442, apiPort = isolated ? 4316 : 4312;
for (const port of [pgPort,apiPort]) {
  const server = createServer();
  await new Promise((resolve,reject) => { server.once('error',reject); server.listen(port,'127.0.0.1',resolve); });
  await new Promise((resolve,reject) => server.close(error => error ? reject(error) : resolve()));
}
const endpoint = process.env.DOCKER_HOST ?? execFileSync('docker',['context','inspect','--format','{{(index .Endpoints "docker").Host}}'],{encoding:'utf8'}).trim();
if (!endpoint.startsWith('unix://')) throw new Error('Only local Docker allowed.');
const directory = await realpath(await mkdtemp(join(tmpdir(),'esty-bp-local-')));
const dockerConfig = await realpath(await mkdtemp(join(tmpdir(),'esty-bp-docker-')));
const environment = {...process.env,DOCKER_HOST:endpoint,DOCKER_CONFIG:dockerConfig};
const docker = (args,options={}) => execFileSync('docker',args,{encoding:'utf8',env:environment,...options});
const name = `esty-bp-${randomBytes(8).toString('hex')}`, password = randomBytes(24).toString('hex');
let id;
try {
  if (docker(['ps','-a','--filter',`name=^/${name}$`,'--format','{{.ID}}']).trim()) throw new Error('Name collision; no adoption.');
  id = docker(['run','--detach','--pull=never','--name',name,'--label',`esty.bp.owner=${name}`,
    '--publish',`127.0.0.1:${pgPort}:5432`,'--tmpfs','/var/lib/postgresql/data:rw,noexec,nosuid,size=256m',
    '--env','POSTGRES_PASSWORD','--env',`POSTGRES_USER=${bootstrap}`,'--env','POSTGRES_DB=etsy_fixture','postgres:17-alpine'],{env:{...environment,POSTGRES_PASSWORD:password},timeout:30000}).trim();
  if (!/^[a-f0-9]{64}$/.test(id) || docker(['port',id,'5432/tcp']).trim() !== `127.0.0.1:${pgPort}`) throw new Error('Fixture binding mismatch.');
  await writeFile(join(directory,'fixture.json'),JSON.stringify({name,id,port:pgPort,password}),{mode:0o600,flag:'wx'});
  const ready = spawnSync('docker',['exec',id,'sh','-c','for i in 1 2 3 4 5; do pg_isready -h 127.0.0.1 -U "$POSTGRES_USER" -d etsy_fixture >/dev/null && exit 0; sleep 1; done; exit 1'],{env:environment,timeout:10000,stdio:'ignore'});
  if (ready.status !== 0) throw new Error('Fixture not ready.');
  console.log(`Owned BP PostgreSQL ${name}:${pgPort}; API:${apiPort}; tmpfs only.`);
  // The maintenance suites create cluster-wide roles. Finish each worker's cleanup before the next starts.
  const testArgs = tests.length > 1 ? ['--test','--test-concurrency=1'] : ['--test'];
  const result = spawnSync(process.execPath,[...testArgs,...tests.map(test => `apps/api/build/tests/${test}.test.js`)],{
    cwd:fileURLToPath(new URL('../../../',import.meta.url)),env:{...environment,BP_TEST_FIXTURE_DIRECTORY:directory},stdio:'inherit',timeout:180000 });
  process.exitCode = result.status ?? 1;
} finally {
  if (id && /^[a-f0-9]{64}$/.test(id)) {
    if (docker(['inspect','--format','{{index .Config.Labels "esty.bp.owner"}}',id]).trim() !== name) throw new Error('Ownership mismatch; refusing cleanup.');
    docker(['rm','--force',id],{stdio:'ignore',timeout:15000});
  }
  await rm(directory,{recursive:true}); await rm(dockerConfig,{recursive:true});
  console.log('Owned fixture and scratch removed; shared services and volumes untouched.');
}
