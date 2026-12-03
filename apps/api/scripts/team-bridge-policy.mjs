import { createHash } from 'node:crypto';
import { canonical } from './activation-retained.mjs';

export const bridgeBeforeDigest = '1abeceddcc07eadf5b7929ed52a786ec8a807a73568f1e214bfab556c3859540';
export const bridgePackagedDigest = '0ed318b24125f9355a013da3303bd0c3cc95b78b82d072c59d732dc5b63b0dd1';
export const bridgeHistoryRole = 'be_bridge_history';
export const bridgeWitness = Object.freeze({
  id: 'dpl_EY8tJ5nhtQpeVhmUx4mskSUy9wbJ',
  origin: 'https://esty-admin-apra6sxq1-khuonghuyhieu0705s-projects.vercel.app',
  revision: '9905a9b85202c070667f9fa8130257d7c2ec8a5c',
  tree: '69ccaed39550c433f22d9a95312e4bec258e3b42',
  configDigest: '2735b4ec8d3d26b9a5e14f81954c25729159b96b62bc6d508754d7b4f337064a',
});
export const bridgeHttpAuthority = Object.freeze({
  version: 1, kind: 'strict-predecessor-http', origin: bridgeWitness.origin,
  project: 'eotmpaliqcxxcotrcols', host: 'aws-0-ap-northeast-2.pooler.supabase.com', database: 'postgres', port: 5432,
});
// This one-time route cannot silently follow application/configuration/dependency changes.
export function assertBridgeRuntimeSource(files) {
  const singles = ['package.json', 'package-lock.json', 'apps/api/package.json', 'apps/api/tsconfig.json', 'apps/api/vercel.json'];
  const runtime = Object.fromEntries(files.filter(file => file.path.startsWith('apps/api/src/')
    || file.path.startsWith('apps/api/config/') || singles.includes(file.path)).map(file => [file.path, file.sha256]));
  if (bridgeHash(runtime) !== '52584253730164a1017bd004154884e69d4a83403e78f9133f5fcd3ad6d77ec4') refuse();
}
const hex = /^[a-f0-9]{64}$/, revision = /^[a-f0-9]{40}$/;
export const bridgeHash = value => createHash('sha256').update(canonical(value)).digest('hex');
function refuse() { throw new Error('Team bridge policy requires exact independent one-time authority.'); }
function object(value, keys) {
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || canonical(Object.keys(value).sort()) !== canonical([...keys].sort())) refuse();
  return value;
}
// This public policy is supplied by approved one-time setup, never by the CI artifact.
export function validateBridgePolicy(value) {
  const policy = object(value, ['version', 'kind', 'target', 'runtimeDigest', 'predecessor', 'history']);
  const prior = object(policy.predecessor, ['id', 'revision', 'tree', 'sourceDigest', 'artifactDigest', 'configDigest']);
  const history = object(policy.history, Object.keys(bridgeHttpAuthority));
  if (policy.version !== 2 || policy.kind !== 'team-bridge-install'
    || policy.target !== 'supabase:eotmpaliqcxxcotrcols' || !hex.test(policy.runtimeDigest ?? '')
    || !/^dpl_[A-Za-z0-9]{1,124}$/.test(prior.id ?? '') || !revision.test(prior.revision ?? '') || !revision.test(prior.tree ?? '')
    || ![prior.sourceDigest, prior.artifactDigest, prior.configDigest].every(value => typeof value === 'string' && hex.test(value))
    || policy.runtimeDigest === prior.configDigest
    || prior.id !== bridgeWitness.id || prior.revision !== bridgeWitness.revision || prior.tree !== bridgeWitness.tree
    || prior.configDigest !== bridgeWitness.configDigest
    || canonical(history) !== canonical(bridgeHttpAuthority)) refuse();
  return JSON.parse(canonical(policy));
}
export function bridgePolicyInput(raw) {
  if (typeof raw !== 'string' || Buffer.byteLength(raw) > 16384) refuse();
  return validateBridgePolicy(JSON.parse(raw));
}
export function bridgeProposal(policy, selectedAt) {
  policy = validateBridgePolicy(policy);
  const start = Date.parse(selectedAt);
  if (!Number.isSafeInteger(start) || new Date(start).toISOString() !== selectedAt) refuse();
  return { policy, policyDigest: bridgeHash(policy), start, expires: start + 3600000,
    liveAfterDigest: bridgeBeforeDigest };
}
export function validateBridgeProposal(value) {
  const proposal = object(value, ['policy', 'policyDigest', 'start', 'expires', 'liveAfterDigest']);
  validateBridgePolicy(proposal.policy);
  if (proposal.policyDigest !== bridgeHash(proposal.policy) || proposal.liveAfterDigest !== bridgeBeforeDigest
    || !Number.isSafeInteger(proposal.start) || proposal.start <= 0 || !Number.isSafeInteger(proposal.expires)
    || proposal.expires !== proposal.start + 3600000) refuse();
  return JSON.parse(canonical(proposal));
}
export function assertBridgeWindow(proposal, now = Date.now()) {
  validateBridgeProposal(proposal);
  if (!Number.isSafeInteger(now) || now < proposal.start || now >= proposal.expires) refuse();
}

// Authenticated REST evidence, not caller environment strings, establishes the protected execution boundary.
export async function authenticateBridgeExecution(request, env, read, sourceBytes) {
  validateBridgeProposal(request.bridge); assertBridgeWindow(request.bridge);
  if (request.mode !== 'team-bridge-install' || env.GITHUB_JOB !== 'bridge_install'
    || env.GITHUB_RUN_ID !== request.controller.run || env.GITHUB_SHA !== request.controller.revision
    || env.GITHUB_RUN_ATTEMPT !== '1' || env.RUNNER_ENVIRONMENT !== 'github-hosted'
    || typeof env.RUNNER_NAME !== 'string' || !env.RUNNER_NAME) refuse();
  const run = await read(`/actions/runs/${request.controller.run}`);
  if (run.id !== Number(request.controller.run) || run.run_attempt !== 1 || run.head_sha !== request.controller.revision
    || run.event !== 'workflow_dispatch' || run.head_branch !== 'main' || run.workflow_id !== 404086547
    || run.path !== '.github/workflows/be-delivery.yml' || run.status !== 'in_progress' || run.conclusion !== null
    || run.repository?.id !== 1430691691 || run.head_repository?.id !== 1430691691) refuse();
  const source = await read(`/contents/.github/workflows/be-delivery.yml?ref=${request.controller.revision}`);
  if (source.type !== 'file' || source.path !== '.github/workflows/be-delivery.yml' || source.encoding !== 'base64'
    || typeof source.content !== 'string' || source.content.length > 256 * 1024 || !Buffer.isBuffer(sourceBytes)) refuse();
  const encoded = source.content.replaceAll('\n', ''), bytes = Buffer.from(encoded, 'base64');
  if (bytes.toString('base64') !== encoded || source.size !== bytes.length || !bytes.equals(sourceBytes)) refuse();
  const jobSource = bytes.toString('utf8').match(/^  bridge_install:\n([\s\S]*?)(?=^  [a-zA-Z_][\w-]*:|$(?![\s\S]))/m)?.[1];
  if (!jobSource?.includes('\n    environment: be-production\n')
    || !jobSource.includes('\n    concurrency:\n      group: esty-admin-be-production\n      cancel-in-progress: false\n')
    || !jobSource.includes('\n    needs: bridge_candidate\n')) refuse();
  const environment = await read('/environments/be-production');
  if (!Array.isArray(environment?.protection_rules)) refuse();
  const reviewers = environment.protection_rules.filter(rule => rule?.type === 'required_reviewers');
  if (environment.name !== 'be-production' || !Number.isSafeInteger(environment.id) || environment.id <= 0
    || environment.can_admins_bypass !== false || !Array.isArray(reviewers) || reviewers.length !== 1
    || !Array.isArray(reviewers[0].reviewers) || !reviewers[0].reviewers.length) refuse();
  const eligible = reviewers[0].reviewers;
  if (eligible.some(entry => !['User', 'Team'].includes(entry?.type)
    || !Number.isSafeInteger(entry?.reviewer?.id) || entry.reviewer.id <= 0)) refuse();
  const approvals = await read(`/actions/runs/${request.controller.run}/approvals`);
  if (!Array.isArray(approvals) || approvals.length !== 1 || approvals[0]?.state !== 'approved'
    || !Number.isSafeInteger(approvals[0].user?.id) || approvals[0].user.id <= 0
    || !Array.isArray(approvals[0].environments) || approvals[0].environments.length !== 1
    || approvals[0].environments[0]?.id !== environment.id || approvals[0].environments[0]?.name !== 'be-production') refuse();
  // Review history identifies a user, not their membership in a configured Team.
  if (!eligible.some(entry => entry.type === 'User' && entry.reviewer.id === approvals[0].user.id)) refuse();
  const jobs = await read(`/actions/runs/${request.controller.run}/jobs?filter=all&per_page=100`);
  if (!Array.isArray(jobs.jobs) || jobs.jobs.length >= 100 || jobs.total_count !== jobs.jobs.length) refuse();
  const candidates = jobs.jobs.filter(job => job.name === 'Prepare SQL-free Team bridge proposal');
  const executions = jobs.jobs.filter(job => job.name === 'Install approved SQL-free Team bridge');
  if (candidates.length !== 1 || executions.length !== 1) refuse();
  const candidate = candidates[0], execution = executions[0];
  for (const job of [candidate, execution]) {
    if (job.run_id !== run.id || job.run_attempt !== 1 || job.head_sha !== run.head_sha
      || !Number.isSafeInteger(job.id) || job.id <= 0) refuse();
  }
  if (candidate.status !== 'completed' || candidate.conclusion !== 'success'
    || !Number.isFinite(Date.parse(candidate.completed_at))
    || Date.parse(candidate.completed_at) < Math.floor(request.bridge.start / 1000) * 1000
    || !Number.isFinite(Date.parse(execution.started_at)) || Date.parse(execution.started_at) < Date.parse(candidate.completed_at)
    || execution.status !== 'in_progress' || execution.conclusion !== null || execution.runner_name !== env.RUNNER_NAME
    || !Number.isSafeInteger(execution.runner_id) || execution.runner_id <= 0) refuse();
  return { run: request.controller.run, job: execution.id, reviewer: approvals[0].user.id,
    environment: environment.id, requestDigest: bridgeHash(request), workflowDigest: createHash('sha256').update(bytes).digest('hex') };
}
