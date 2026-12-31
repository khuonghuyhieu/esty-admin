import { artifactTarget, canonical } from './artifact.js';
import { responseBytes } from './ci-tools.js';
import { bridgeBeforeDigest, bridgeHash, bridgeWitness, validateBridgePolicy } from './team-bridge-policy.mjs';
import type { BridgeProposal } from './team-bridge-install.js';

export interface BridgeHttpObservation {
  version: 1; kind: 'strict-predecessor-http'; authorityDigest: string;
  witness: BridgeProposal['policy']['predecessor']; origin: string; expectedAlias: string; historyDigest: string;
  startedAt: number; completedAt: number;
  response: { status: 200; serverDate: number; cache: 'BYPASS'; cacheControl: string; age: string | null;
    body: { status: 'ready'; database: 'up'; migrations: 'current' } };
}
const ready = { status: 'ready', database: 'up', migrations: 'current' };
function refuse(): never { throw new Error('Pinned strict predecessor HTTP history proof is unavailable or differs.'); }
function object(value: unknown): Record<string, any> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) refuse();
  return value as Record<string, any>;
}
function keys(value: unknown, expected: string[]): void {
  if (canonical(Object.keys(object(value)).sort()) !== canonical(expected.sort())) refuse();
}
function cacheControl(value: unknown): boolean {
  if (typeof value !== 'string' || value.length > 256) return false;
  const directives = value.toLowerCase().split(',').map(part => part.trim());
  return new Set(directives).size === directives.length
    && directives.every(part => ['public', 'private', 'max-age=0', 'must-revalidate', 'no-cache', 'no-store'].includes(part))
    && !(directives.includes('public') && directives.includes('private'))
    && (directives.includes('no-store') || (directives.includes('max-age=0') && directives.includes('must-revalidate')));
}
export function validateBridgeHttpObservation(value: unknown, input: unknown, expectedAlias: string, now = Date.now()): BridgeHttpObservation {
  const policy = validateBridgePolicy(input), proof = object(value), response = object(proof.response);
  keys(proof, ['version', 'kind', 'authorityDigest', 'witness', 'origin', 'expectedAlias', 'historyDigest', 'startedAt', 'completedAt', 'response']);
  keys(response, ['status', 'serverDate', 'cache', 'cacheControl', 'age', 'body']);
  if (proof.version !== 1 || proof.kind !== 'strict-predecessor-http' || proof.authorityDigest !== bridgeHash(policy)
    || canonical(proof.witness) !== canonical(policy.predecessor) || proof.origin !== bridgeWitness.origin
    || !/^dpl_[A-Za-z0-9]{1,124}$/.test(expectedAlias) || proof.expectedAlias !== expectedAlias
    || proof.historyDigest !== bridgeBeforeDigest || !Number.isSafeInteger(proof.startedAt)
    || !Number.isSafeInteger(proof.completedAt) || proof.startedAt <= 0 || proof.completedAt < proof.startedAt
    || proof.completedAt - proof.startedAt > 10000 || proof.completedAt > now
    || response.status !== 200 || response.cache !== 'BYPASS' || !cacheControl(response.cacheControl)
    || ![null, '0'].includes(response.age) || !Number.isSafeInteger(response.serverDate)
    || response.serverDate < proof.startedAt - 5000 || response.serverDate > proof.completedAt + 5000
    || canonical(response.body) !== canonical(ready)) refuse();
  return proof as BridgeHttpObservation;
}

// Only these exact project-scoped GETs and the fixed protected health URL can receive credentials.
export async function observeBridgeHttpHistory(input: unknown, expectedAlias: string,
  credentials: { vercel: string; bearer: string; bypass: string }, signal: AbortSignal,
  transport: typeof fetch = fetch): Promise<BridgeHttpObservation> {
  const policy = validateBridgePolicy(input), prior = policy.predecessor;
  if (!/^dpl_[A-Za-z0-9]{1,124}$/.test(expectedAlias)
    || !/^[a-f0-9]{64}$/.test(credentials.bearer)
    || [credentials.vercel, credentials.bypass].some(value => !/^[\x21-\x7e]{16,512}$/.test(value))) refuse();
  signal.throwIfAborted();
  const startedAt = Date.now(), deadline = AbortSignal.any([signal, AbortSignal.timeout(10000)]);
  const hostname = new URL(bridgeWitness.origin).hostname;
  const paths = [`/v13/deployments/${prior.id}`, `/v13/deployments/${hostname}`,
    `/v9/projects/${artifactTarget.project}/domains/api.fizzyglobalco.com`, '/v4/aliases/api.fizzyglobalco.com'];
  const get = async (url: string, headers: Record<string, string>) => {
    deadline.throwIfAborted();
    const response = await transport(url, { method: 'GET', redirect: 'error', cache: 'no-store', signal: deadline,
      headers: { Accept: 'application/json', 'Cache-Control': 'no-cache, no-store', Pragma: 'no-cache', ...headers } });
    if (response.status !== 200 || response.redirected || response.url !== url) {
      await response.body?.cancel(); refuse();
    }
    return response;
  };
  const json = async (response: Response, maximum: number) => {
    const bytes = await responseBytes(response, maximum);
    deadline.throwIfAborted();
    try { return object(JSON.parse(bytes.toString('utf8'))); } catch { refuse(); }
  };
  const binding = async () => {
    for (const [index, path] of paths.entries()) {
      const url = new URL(path, 'https://api.vercel.com');
      url.searchParams.set('teamId', artifactTarget.owner); url.searchParams.set('slug', artifactTarget.scope);
      const value = await json(await get(url.href, { Authorization: `Bearer ${credentials.vercel}` }), 65536);
      if (index < 2) {
        const meta = object(value.meta);
        if (value.id !== prior.id || value.url !== hostname || value.projectId !== artifactTarget.project
          || value.ownerId !== artifactTarget.owner || value.target !== 'production' || value.readyState !== 'READY'
          || value.deletedAt || value.gitSource || canonical(value.regions) !== canonical(['icn1'])
          || meta.sourceCommit !== prior.revision || meta.sourceDigest !== prior.sourceDigest
          || meta.artifactSha256 !== prior.artifactDigest) refuse();
      } else if (index === 2) {
        if (value.name !== 'api.fizzyglobalco.com' || value.projectId !== artifactTarget.project || value.verified !== true
          || value.redirect || value.gitBranch || value.customEnvironmentId) refuse();
      } else if (value.alias !== 'api.fizzyglobalco.com' || value.projectId !== artifactTarget.project
        || value.deploymentId !== expectedAlias || (value.deployment != null && object(value.deployment).id !== expectedAlias)
        || value.deletedAt || value.redirect || value.microfrontends) refuse();
    }
  };
  await binding();
  const response = await get(`${bridgeWitness.origin}/health/ready`, {
    Authorization: `Bearer ${credentials.bearer}`, 'x-vercel-protection-bypass': credentials.bypass,
  });
  if (response.headers.get('x-activation-config-digest') !== prior.configDigest
    || response.headers.has('x-app-schema-mode') || !/^application\/json(?:\s*;|$)/i.test(response.headers.get('content-type') ?? '')) {
    await response.body?.cancel(); refuse();
  }
  const date = response.headers.get('date'), serverDate = Date.parse(date ?? '');
  if (!Number.isFinite(serverDate) || new Date(serverDate).toUTCString() !== date) { await response.body?.cancel(); refuse(); }
  const body = await json(response, 1024);
  const observation = { version: 1, kind: 'strict-predecessor-http', authorityDigest: bridgeHash(policy), witness: prior,
    origin: bridgeWitness.origin, expectedAlias, historyDigest: bridgeBeforeDigest, startedAt, completedAt: Date.now(),
    response: { status: response.status, serverDate, cache: response.headers.get('x-vercel-cache'),
      cacheControl: response.headers.get('cache-control'), age: response.headers.get('age'), body } };
  validateBridgeHttpObservation(observation, policy, expectedAlias);
  await binding(); deadline.throwIfAborted();
  observation.completedAt = Date.now();
  return validateBridgeHttpObservation(observation, policy, expectedAlias);
}
