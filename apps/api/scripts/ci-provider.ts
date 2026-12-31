import { artifactTarget, canonical, sha256 } from './artifact.js';
import type { VerifiedArtifact } from './artifact.js';
import { fileMode, vercelDeployment } from './vercel-deploy.js';
import { checkHostedHttp } from './hosted-acceptance.js';
import { responseBytes } from './ci-tools.js';
import { verifyUploadedArchive } from './ci-archive.js';
import { validateActivationPacket, verifyActivationArtifact } from './activation-journal.js';
import type { ActivationPacket } from './activation-journal.js';
import { verifyRoutineArtifact } from './ci-migrations.js';
import type { RoutineSchema } from './ci-migrations.js';
import { validateReleaseRequest } from './ci-delivery.js';
import type { ReleaseDiagnostics, ReleaseRequest } from './ci-delivery.js';
import { historicalHandoffDigest, historicalRecordId, historicalSnapshot, proveHistoricalHandoff, proveFailedAuthorizations,
  historicalMetadataReadback, proveCompletedRecovery, proveSupplierStop } from './historical-release.js';
import type { FailedAuthorizationAdmission, HistoricalAdmission, HistoricalItem, HistoricalIo } from './historical-release.js';
import { stoppedEtsyContinuation, stoppedReadinessContinuation, committedEtsyContinuation, isFailedReplacementReservation,
  manualGithubIo, validateAuthorizationProducerArchive, matchesPinnedHistoricalRun } from './activation-preflight-disposition.mjs';
import { heldEtsyIncident, verifyHeldEtsyReceipts, verifyEtsyArtifact, continuationApplication,
  continuationReplacement, etsyProviderOperations, verifyStoppedEtsyContinuation, verifyStoppedReadinessContinuation,
  verifyCommittedEtsyContinuation, continuationClaimKey } from './etsy-release.js';
import type { EtsyContinuationApproval } from './etsy-release.js';
import { extractRoutineBundle } from './routine-retained.mjs';
import { join } from 'node:path';
import { normalizeManualArchive } from './activation-archive-transport.mjs';
import { assertBridgeWindow } from './team-bridge-policy.mjs';
import { activationRuntimeKeys } from '../src/config/activation-config.js';
import { currentAppMetadata } from './activation-configuration.js';
import { transitions } from '../src/config/fulfillment-transition.mjs';

export const repository = 'khuonghuyhieu/esty-admin';
export const deploymentId = /^dpl_[A-Za-z0-9]{1,124}$/;
const task = 'deploy:esty-be-ci';
function privateProvisioningHealth(response: Response): boolean {
  const policy = response.headers.get('cache-control');
  const directives = policy && policy.length <= 256 ? policy.toLowerCase().split(',').map(part => part.trim()) : [];
  return directives.includes('private') && directives.includes('no-store')
    && new Set(directives).size === directives.length
    && directives.every(part => part === 'private' || part === 'no-store' || part === 'no-cache'
      || part === 'max-age=0' || part === 'must-revalidate');
}
export interface RunIdentity { revision: string; tree: string; run: string }
export interface RoutineDeliveryApproval extends RoutineSchema {
  configDigest: string; requestDigest: string; strictPacketDigest?: string; request?: ReleaseRequest; held?: HeldEtsyAdmission;
  heldExecution?: Record<string, unknown>;
}
export interface Candidate { id: string; origin: string; ready: boolean }
export interface DeliveryProvider {
  currentMain(): Promise<void>;
  preflight(): Promise<string>;
  reserve(): Promise<number>;
  record(journal: number, state: 'in_progress' | 'success' | 'error', description: string): Promise<void>;
  inspect(id: string): Promise<Candidate>;
  attest(id: string): Promise<void>;
  binding(id: string): Promise<void>;
  http(origin: string, candidate: boolean): Promise<void>;
}
export interface RoutineProvider extends DeliveryProvider {
  confirmRoutineJournal(journal: number, description: string, state?: 'in_progress' | 'success'): Promise<void>;
  reconcileRoutineJournal(journal: number): Promise<{ journal: number; requestDigest: string; description: string | null;
    state: string; acknowledgedIds: string[] }>;
  compatiblePredecessor(): Promise<void>;
}
export interface ActivationProvider extends DeliveryProvider {
  confirmJournal(journal: number, state: 'in_progress' | 'success', description: string): Promise<void>;
  acceptFrontend(receipt: unknown, approvedDigest: string): Promise<void>;
}
export interface ActivationDeliveryContext {
  packet: ActivationPacket; packetDigest: string; phase: 'bridge' | 'app';
}
function object(value: unknown): Record<string, any> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Unconfirmed provider object.');
  return value as Record<string, any>;
}
function numeric(value: unknown): value is number { return typeof value === 'number' && Number.isSafeInteger(value) && value > 0; }
export function inspectCandidate(value: unknown, id: string, artifact: VerifiedArtifact, run: RunIdentity,
  activation?: ActivationDeliveryContext): Candidate {
  const deployed = object(value), meta = object(deployed.meta);
  if (!deploymentId.test(id) || deployed.id !== id || deployed.projectId !== artifactTarget.project || deployed.ownerId !== artifactTarget.owner
    || deployed.target !== 'production' || deployed.gitSource || meta.sourceCommit !== run.revision
    || meta.artifactSha256 !== artifact.digest || meta.sourceDigest !== artifact.manifest.source.digest
    || !Array.isArray(deployed.regions) || deployed.regions.length !== 1 || deployed.regions[0] !== 'icn1'
    || typeof deployed.url !== 'string' || !/^[a-z0-9-]+\.vercel\.app$/.test(deployed.url)
    || !['QUEUED', 'INITIALIZING', 'BUILDING', 'READY'].includes(deployed.readyState)) throw new Error('Candidate identity or state differs.');
  if (activation && (meta.activationRun !== activation.packet.runId || meta.activationPhase !== activation.phase
    || meta.activationPacket !== activation.packetDigest || meta.activationConfigDigest !==
      (activation.phase === 'bridge' ? activation.packet.bridgeConfigDigest : activation.packet.appConfigDigest))) {
    throw new Error('Candidate activation declaration differs.');
  }
  return { id, origin: `https://${deployed.url}`, ready: deployed.readyState === 'READY' };
}
export function uploadedCandidatePartition(roots: unknown): string {
  if (!Array.isArray(roots) || roots.length !== 2) throw new Error('Unsupported uploaded file envelope.');
  const source = object(roots.find(entry => object(entry).name === 'src'));
  const output = object(roots.find(entry => object(entry).name === 'out'));
  if (source.type !== 'directory' || output.type !== 'directory' || fileMode(source.mode) !== 0o40555 || fileMode(output.mode) !== 0o40555
    || !Array.isArray(source.children) || source.children.length !== 1 || !Array.isArray(output.children) || output.children.length !== 1) {
    throw new Error('Uploaded archive namespaces differ.');
  }
  const file = object(source.children[0]), lambda = object(output.children[0]);
  if (file.name !== 'project.tgz' || file.type !== 'file' || !/^[a-f0-9]{40}$/.test(file.uid)
    || lambda.name !== 'index' || lambda.type !== 'lambda' || fileMode(lambda.mode) !== 0o140666
    || (lambda.children !== undefined && (!Array.isArray(lambda.children) || lambda.children.length))) throw new Error('Uploaded archive identity differs.');
  return file.uid as string;
}
export function verifyCandidateArchive(content: unknown, uid: string, artifact: VerifiedArtifact): string {
  const value = object(content);
  if (!/^[a-f0-9]{40}$/.test(uid) || typeof value.data !== 'string' || value.data.length > 350 * 1024 * 1024) {
    throw new Error('Archive content is unavailable.');
  }
  const bytes = Buffer.from(value.data, 'base64');
  if (bytes.toString('base64') !== value.data) throw new Error('Noncanonical archive encoding.');
  verifyUploadedArchive(bytes, artifact.manifest.files.filter(file => file.path.startsWith('.vercel/output/')), uid);
  return sha256(bytes);
}

export interface HeldEtsyAdmission {
  origin: ReturnType<typeof verifyHeldEtsyReceipts>; application: VerifiedArtifact; receiptZip: Buffer;
  record: Record<string, any>; statuses: Record<string, any>[]; recheck(): Promise<void>;
  stopped?: { receiptZip: Buffer; record: Record<string, unknown>; statuses: Record<string, unknown>[] };
  readinessStopped?: { receiptZip: Buffer; record: Record<string, unknown>; statuses: Record<string, unknown>[] };
  committed?: { receiptZip: Buffer; record: Record<string, unknown>; statuses: Record<string, unknown>[] };
}
const heldJournalDigest = '04ddcd749898e66e53d2140a7e43933c4787d2ea88a4f7c949b0d1e9a60757e0';
const heldStatusesDigest = '863e91807013518be4cdffc995a4b9d6d1f21cc0e26f5ea26b702e7eceb718b9';
export async function confirmHeldEtsyIncident(io: Pick<HistoricalIo, 'read'>): Promise<void> {
  const record = await io.read(`/deployments/${heldEtsyIncident.journal}`);
  const statuses = await io.read(`/deployments/${heldEtsyIncident.journal}/statuses?per_page=100`);
  if (sha256(canonical(record)) !== heldJournalDigest || sha256(canonical(statuses)) !== heldStatusesDigest) {
    throw new Error('Held continuation refused: original journal or complete statuses changed.');
  }
}
export async function proveHeldEtsyIncident(approval: EtsyContinuationApproval, io: HistoricalIo, destination: string,
  signal: AbortSignal, diagnostics?: ReleaseDiagnostics): Promise<HeldEtsyAdmission> {
  const require = (condition: unknown, name: string): void => {
    diagnostics?.trace?.check(`held.${name}`, Boolean(condition), 'original-evidence-mismatch');
    if (!condition) throw new Error(`Held continuation refused: ${name}.`);
  };
  const { proofIo, recheck } = historicalMetadataReadback(io, signal), pin = heldEtsyIncident;
  const run = object(await proofIo.read(`/actions/runs/${pin.run}`));
  const jobs = object(await proofIo.read(`/actions/runs/${pin.run}/jobs?filter=all&per_page=100`));
  // These complete immutable observations include ordered job/step conclusions,
  // source/attempt identities, timestamps and the original failed pre-SQL step.
  require(matchesPinnedHistoricalRun(run, 'de31affbd794d47e0be7120ae20a0460aada63fb404d42c4f31b23faa49b2c2a')
    && sha256(canonical(jobs)) === '9a970fd80f098a51a19a9e937508c1763be3652327d3558156cddde0baf3fafe', 'original-run-and-steps');
  const record = object(await proofIo.read(`/deployments/${pin.journal}`));
  const statuses = await proofIo.read(`/deployments/${pin.journal}/statuses?per_page=100`);
  require(sha256(canonical(record)) === heldJournalDigest && sha256(canonical(statuses)) === heldStatusesDigest, 'original-full-journal');
  const source = object(await proofIo.read(`/commits/${pin.revision}`));
  require(source.sha === pin.revision && object(object(source.commit).tree).sha === pin.tree, 'original-source-tree');
  const workflow = object(await proofIo.read(`/contents/.github/workflows/be-delivery.yml?ref=${pin.revision}`));
  require(workflow.type === 'file' && workflow.path === '.github/workflows/be-delivery.yml'
    && workflow.encoding === 'base64' && typeof workflow.content === 'string' && workflow.content.length <= 256 * 1024,
  'original-workflow-content');
  const encoded = workflow.content.replace(/\n/g, ''), workflowBytes = Buffer.from(encoded, 'base64');
  require(workflowBytes.toString('base64') === encoded && workflowBytes.length === workflow.size
    && sha256(workflowBytes) === 'c9cd73e744ff32998b9874d0782480bc2c2eff1c92d1ec00f1be5d189ef89a53', 'original-workflow-source');
  const producer = object(await proofIo.read(`/actions/runs/${pin.producer}`));
  require(String(producer.id) === pin.producer && producer.run_attempt === 1 && producer.status === 'completed'
    && producer.conclusion === 'success' && producer.head_sha === pin.revision && producer.head_branch === 'main'
    && producer.path === '.github/workflows/be-delivery.yml' && producer.workflow_id === run.workflow_id
    && ['push', 'workflow_dispatch'].includes(producer.event)
    && object(producer.repository).id === 1430691691 && object(producer.head_repository).id === 1430691691
    && object(producer.repository).full_name === repository && object(producer.head_repository).full_name === repository,
  'original-producer');
  require(Date.parse(producer.updated_at) <= Date.parse(run.created_at), 'original-producer-precedes-consumer');
  const producerJobs = object(await proofIo.read(`/actions/runs/${pin.producer}/jobs?filter=all&per_page=100`));
  require(Array.isArray(producerJobs.jobs) && producerJobs.total_count === producerJobs.jobs.length
    && producerJobs.jobs.length === 6 && new Set(producerJobs.jobs.map((job: any) => job.id)).size === 6,
  'original-producer-jobs');
  const checks = producerJobs.jobs.filter((job: any) => job.name === 'BE required checks');
  require(checks.length === 1 && checks[0].status === 'completed' && checks[0].conclusion === 'success'
    && String(checks[0].run_id) === pin.producer && checks[0].head_sha === pin.revision && checks[0].run_attempt === 1
    && Array.isArray(checks[0].steps) && checks[0].steps.length > 0 && checks[0].steps.length < 100
    && new Set(checks[0].steps.map((step: any) => step.name)).size === checks[0].steps.length
    && checks[0].steps.every((step: any) => step.status === 'completed' && step.conclusion === 'success')
    && ['Compile exact API source', 'Build native artifact and require functional plus actual HTTP-to-test-DB checks',
      'Retain one immutable mode-preserving tested bundle'].every(name => checks[0].steps.some((step: any) => step.name === name)),
  'original-producer-checks');
  const expirations: number[] = [];
  const artifact = async (runId: string, artifactId: number, name: string, job: any, maximum: number) => {
    const list = object(await proofIo.read(`/actions/runs/${runId}/artifacts?per_page=100`));
    require(Array.isArray(list.artifacts) && list.artifacts.length < 100 && list.total_count === list.artifacts.length
      && new Set(list.artifacts.map((item: any) => item.id)).size === list.artifacts.length, 'original-complete-artifacts');
    const found = list.artifacts.filter((item: any) => item.name === name);
    require(found.length === 1, 'original-unique-artifact');
    const item = object(found[0]), binding = object(item.workflow_run), expires = Date.parse(item.expires_at);
    require(item.id === artifactId && item.expired === false && numeric(item.size_in_bytes) && item.size_in_bytes <= maximum
      && /^sha256:[a-f0-9]{64}$/.test(item.digest) && expires > Date.now()
      && String(binding.id) === runId && binding.head_sha === pin.revision && binding.head_branch === 'main'
      && binding.repository_id === 1430691691 && binding.head_repository_id === 1430691691
      && Date.parse(item.created_at) >= Date.parse(job.started_at) && Date.parse(item.created_at) <= Date.parse(job.completed_at),
    'original-artifact-provenance');
    expirations.push(expires);
    return item;
  };
  const production = jobs.jobs.find((job: any) => job.id === pin.job);
  const receipt = await artifact(pin.run, pin.receiptArtifact, `be-delivery-receipts-${pin.run}-1`, production, 65536);
  require(receipt.digest === `sha256:${pin.receiptZipDigest}` && receipt.size_in_bytes === 4072, 'original-receipt-zip-binding');
  const receiptZip = await proofIo.download(pin.receiptArtifact, 65536);
  require(receiptZip.length === receipt.size_in_bytes, 'original-receipt-size');
  const origin = verifyHeldEtsyReceipts(receiptZip, approval.originalPacket, diagnostics);
  require(canonical(record.payload.releaseRequest) === canonical(origin.request)
    && (statuses as any[]).some(status => status.description === `ack:${origin.id}`), 'original-local-remote-ack');
  const produced = await artifact(pin.producer, pin.artifactId, `be-tested-${pin.producer}-1`, checks[0], 64 * 1024 * 1024);
  const producerZip = await proofIo.download(pin.artifactId, 64 * 1024 * 1024);
  require(producerZip.length === produced.size_in_bytes, 'original-producer-size');
  const packaged = validateAuthorizationProducerArchive(producerZip, produced.digest.slice(7), diagnostics?.trace);
  require(canonical(packaged.approval) === canonical({ version: 1, mode: 'release', producer: origin.request.producer,
    artifactDigest: pin.artifactDigest, sourceDigest: pin.sourceDigest, archiveDigest: pin.archiveDigest,
    operatorDigest: origin.request.operatorDigest, schemaDigest: origin.request.schema.targetDigest }), 'original-packaged-approval');
  // Parse the entire source-closed archive, but materialize only application data.
  await extractRoutineBundle(packaged.archive, pin.archiveDigest, destination, true);
  const application = verifyEtsyArtifact(approval.originalPacket, join(destination, 'artifact'));
  const stable = async () => {
    await recheck();
    require(expirations.every(expires => expires > Date.now()), 'original-evidence-unexpired');
    signal.throwIfAborted();
  };
  await stable();
  return { origin, application, receiptZip, record, statuses: statuses as Record<string, any>[], recheck: stable };
}

export async function confirmStoppedEtsyContinuation(io: Pick<HistoricalIo, 'read'>, readiness = false, recovery = false): Promise<void> {
  if (recovery) await confirmStoppedEtsyContinuation(io, true);
  else if (readiness) await confirmStoppedEtsyContinuation(io);
  const pin = recovery ? committedEtsyContinuation : readiness ? stoppedReadinessContinuation : stoppedEtsyContinuation;
  const record = await io.read(`/deployments/${pin.journal}`);
  const statuses = await io.read(`/deployments/${pin.journal}/statuses?per_page=100`);
  if (sha256(canonical(record)) !== pin.journalDigest || sha256(canonical(statuses)) !== pin.statusesDigest) {
    throw new Error('Replacement refused: stopped continuation journal or complete statuses changed.');
  }
}
export async function proveEtsyReplacement(approval: EtsyContinuationApproval, held: HeldEtsyAdmission,
  io: HistoricalIo, destination: string, signal: AbortSignal, diagnostics?: ReleaseDiagnostics): Promise<HeldEtsyAdmission> {
  const require = (condition: unknown, name: string): void => {
    diagnostics?.trace?.check(`replacement.${name}`, Boolean(condition), 'replacement-evidence-mismatch');
    if (!condition) throw new Error(`Replacement refused: ${name}.`);
  };
  const candidate = continuationReplacement(approval), recovery = approval.kind === 'promote-etsy-recovery';
  const readiness = approval.kind === 'readiness-etsy-continuation' || recovery;
  require(candidate !== undefined, 'explicit-approval');
  if (!candidate) throw new Error('Replacement approval is absent.');
  const { proofIo, recheck } = historicalMetadataReadback(io, signal);
  const stops: NonNullable<HeldEtsyAdmission['stopped']>[] = [];
  const expirations: number[] = [];
  const archived = async (runId: string, id: number, name: string, revision: string, job: Record<string, unknown>, digest: string, maximum: number) => {
    const list = object(await proofIo.read(`/actions/runs/${runId}/artifacts?per_page=100`));
    require(Array.isArray(list.artifacts) && list.artifacts.length < 100 && list.total_count === list.artifacts.length
      && new Set(list.artifacts.map((item: unknown) => object(item).id)).size === list.artifacts.length, 'complete-artifact-list');
    const found = list.artifacts.filter((item: unknown) => object(item).name === name);
    require(found.length === 1, 'unique-artifact');
    const item = object(found[0]), binding = object(item.workflow_run), expiry = Date.parse(item.expires_at);
    require(item.id === id && item.expired === false && item.digest === `sha256:${digest}`
      && numeric(item.size_in_bytes) && item.size_in_bytes <= maximum && expiry > Date.now()
      && String(binding.id) === runId && binding.head_sha === revision && binding.head_branch === 'main'
      && binding.repository_id === 1430691691 && binding.head_repository_id === 1430691691
      && typeof job.started_at === 'string' && typeof job.completed_at === 'string'
      && Date.parse(item.created_at) >= Date.parse(job.started_at) && Date.parse(item.created_at) <= Date.parse(job.completed_at),
    'artifact-provenance');
    expirations.push(expiry);
    const zip = await proofIo.download(id, maximum);
    require(zip.length === item.size_in_bytes && sha256(zip) === digest, 'artifact-bytes');
    return zip;
  };
  const pins = [stoppedEtsyContinuation, ...(readiness ? [stoppedReadinessContinuation] : []),
    ...(recovery ? [committedEtsyContinuation] : [])];
  for (const pin of pins) {
    const run = object(await proofIo.read(`/actions/runs/${pin.run}`));
    const jobs = object(await proofIo.read(`/actions/runs/${pin.run}/jobs?filter=all&per_page=100`));
    const record = object(await proofIo.read(`/deployments/${pin.journal}`));
    const statuses = await proofIo.read(`/deployments/${pin.journal}/statuses?per_page=100`);
    if (!Array.isArray(statuses)) throw new Error('Replacement refused: stopped statuses are absent.');
    require(matchesPinnedHistoricalRun(run, pin.runDigest) && sha256(canonical(jobs)) === pin.jobsDigest
      && sha256(canonical(record)) === pin.journalDigest && sha256(canonical(statuses)) === pin.statusesDigest, 'exact-stopped-history');
    const production = jobs.jobs.find((job: unknown) => object(job).id === pin.job);
    const receiptZip = await archived(pin.run, pin.receiptArtifact, `be-delivery-receipts-${pin.run}-1`,
      run.head_sha, production, pin.receiptZipDigest, 65536);
    const proof = pin === committedEtsyContinuation ? verifyCommittedEtsyContinuation(receiptZip, diagnostics)
      : pin === stoppedReadinessContinuation ? verifyStoppedReadinessContinuation(receiptZip, diagnostics)
        : verifyStoppedEtsyContinuation(receiptZip, diagnostics);
    if (pin === committedEtsyContinuation) {
      const workflow = object(await proofIo.read(`/contents/.github/workflows/be-delivery.yml?ref=${run.head_sha}`));
      require(workflow.type === 'file' && workflow.path === '.github/workflows/be-delivery.yml' && workflow.encoding === 'base64'
        && typeof workflow.content === 'string' && workflow.content.length <= 256 * 1024, 'committed-workflow-content');
      const encoded = workflow.content.replace(/\n/g, ''), source = Buffer.from(encoded, 'base64');
      require(source.toString('base64') === encoded && source.length === workflow.size
        && sha256(source) === committedEtsyContinuation.workflowDigest, 'committed-workflow-bytes');
      require(object(statuses[2]).id === committedEtsyContinuation.sqlReceiptStatus, 'committed-sql-status');
    }
    require(canonical(proof.origin) === canonical(held.origin) && canonical(record.payload.releaseRequest) === canonical(proof.request)
      && canonical(statuses.map(status => object(status).description)) === canonical([...proof.descriptions].reverse()),
    'stopped-local-remote-proof');
    stops.push({ receiptZip, record, statuses: statuses.map(object) });
  }
  const source = object(await proofIo.read(`/commits/${candidate.revision}`));
  require(source.sha === candidate.revision && object(object(source.commit).tree).sha === candidate.tree, 'replacement-source-tree');
  const producer = object(await proofIo.read(`/actions/runs/${candidate.producer}`));
  require(String(producer.id) === candidate.producer && producer.run_attempt === 1 && producer.status === 'completed'
    && producer.conclusion === 'success' && producer.head_sha === candidate.revision && producer.head_branch === 'main'
    && producer.path === '.github/workflows/be-delivery.yml' && producer.workflow_id === 404086547
    && ['push', 'workflow_dispatch'].includes(producer.event)
    && object(producer.repository).id === 1430691691 && object(producer.head_repository).id === 1430691691
    && object(producer.repository).full_name === repository && object(producer.head_repository).full_name === repository,
  'replacement-producer');
  const producerJobs = object(await proofIo.read(`/actions/runs/${candidate.producer}/jobs?filter=all&per_page=100`));
  require(Array.isArray(producerJobs.jobs) && producerJobs.total_count === producerJobs.jobs.length && producerJobs.jobs.length === 6
    && new Set(producerJobs.jobs.map((job: unknown) => object(job).id)).size === 6, 'replacement-producer-jobs');
  const checks = producerJobs.jobs.filter((job: unknown) => object(job).name === 'BE required checks');
  require(checks.length === 1 && checks[0].status === 'completed' && checks[0].conclusion === 'success'
    && String(checks[0].run_id) === candidate.producer && checks[0].head_sha === candidate.revision && checks[0].run_attempt === 1
    && Array.isArray(checks[0].steps) && checks[0].steps.length > 0 && checks[0].steps.length < 100
    && new Set(checks[0].steps.map((step: unknown) => object(step).name)).size === checks[0].steps.length
    && checks[0].steps.every((step: unknown) => object(step).status === 'completed' && object(step).conclusion === 'success')
    && ['Compile exact API source', 'Build native artifact and require functional plus actual HTTP-to-test-DB checks',
      'Retain one immutable mode-preserving tested bundle'].every(name => checks[0].steps.some((step: unknown) => object(step).name === name)),
  'replacement-required-checks');
  const zip = await archived(candidate.producer, candidate.artifactId, `be-tested-${candidate.producer}-1`,
    candidate.revision, checks[0], candidate.zipDigest, 64 * 1024 * 1024);
  const packaged = validateAuthorizationProducerArchive(zip, candidate.zipDigest, diagnostics?.trace);
  require(canonical(packaged.approval) === canonical({ version: 1, mode: 'release',
    producer: { run: candidate.producer, revision: candidate.revision, tree: candidate.tree },
    artifactDigest: candidate.artifactDigest, sourceDigest: candidate.sourceDigest, archiveDigest: candidate.archiveDigest,
    operatorDigest: candidate.operatorDigest, schemaDigest: approval.originalPacket.targetDigest }), 'replacement-packaged-approval');
  await extractRoutineBundle(packaged.archive, candidate.archiveDigest, destination, true);
  const application = verifyEtsyArtifact(continuationApplication(approval), join(destination, 'artifact'));
  const stable = async () => {
    await held.recheck(); await recheck();
    require(expirations.every(expiry => expiry > Date.now()), 'unexpired-evidence');
    signal.throwIfAborted();
  };
  await stable();
  return { ...held, application, recheck: stable, stopped: stops[0], ...(readiness ? { readinessStopped: stops[1] } : {}),
    ...(recovery ? { committed: stops[2] } : {}) };
}

export function createProvider(artifact: VerifiedArtifact, run: RunIdentity, schema: RoutineDeliveryApproval,
  credentials: { github: string; vercel: string; bearer: string; bypass: string }, signal: AbortSignal,
  transport: typeof fetch = fetch, diagnostics?: ReleaseDiagnostics): RoutineProvider {
  return providerImplementation(artifact, run, credentials, signal, transport, undefined, schema, diagnostics);
}
export function createActivationProvider(artifact: VerifiedArtifact, run: RunIdentity,
  credentials: { github: string; vercel: string; bearer: string }, signal: AbortSignal,
  activation: ActivationDeliveryContext, transport: typeof fetch = fetch): ActivationProvider {
  validateActivationPacket(activation.packet, activation.packetDigest);
  if (activation.packet.target === 'local' || !['bridge', 'app'].includes(activation.phase)
    || activation.packet.revision !== run.revision || activation.packet.tree !== run.tree) throw new Error('Activation delivery binding differs.');
  return providerImplementation(artifact, run, { ...credentials, bypass: '' }, signal, transport, activation);
}
function providerImplementation(artifact: VerifiedArtifact, run: RunIdentity,
  credentials: { github: string; vercel: string; bearer: string; bypass: string }, signal: AbortSignal,
  transport: typeof fetch, activation?: ActivationDeliveryContext, schema?: RoutineDeliveryApproval,
  diagnostics?: ReleaseDiagnostics): ActivationProvider & RoutineProvider {
  diagnostics?.trace?.event('provider.credentials', 'started', 'validate-existing-consumer-inputs');
  diagnostics?.trace?.registerSecrets([credentials.github, credentials.vercel, credentials.bearer, credentials.bypass]);
  const predicate = (name: string, condition: boolean, message: string) => {
    diagnostics?.trace?.check(name, condition, 'approved-contract-mismatch');
    if (!condition) throw new Error(message);
  };
  const expectedConfigDigest = schema?.configDigest;
  predicate('configuration.runtime-approval', Boolean(activation) || (typeof expectedConfigDigest === 'string' && /^[a-f0-9]{64}$/.test(expectedConfigDigest)),
    'An independently approved full runtime configuration digest is required.');
  if (!activation && (!/^[a-f0-9]{64}$/.test(schema?.requestDigest ?? '')
    || (schema?.strictPacketDigest !== undefined && (!/^[a-f0-9]{64}$/.test(schema.strictPacketDigest) || schema.migration)))) {
    throw new Error('The complete approved release request binding is required.');
  }
  const approvedRequest = schema?.request
    ? validateReleaseRequest(schema.request, { version: 1, requestDigest: schema.requestDigest }) : undefined;
  const transition = transitions.find(entry => approvedRequest?.schemaCompatibility
    ? entry.compatibility === approvedRequest.schemaCompatibility : entry.targetDigest === approvedRequest?.schema.targetDigest);
  const recovery = approvedRequest?.continuation?.kind === 'promote-etsy-recovery';
  const readiness = approvedRequest?.continuation?.kind === 'readiness-etsy-continuation' || recovery;
  if (approvedRequest && schema) {
    predicate('reservation.request-binding', canonical(approvedRequest.controller) === canonical(run)
      && approvedRequest.artifactDigest === artifact.digest && approvedRequest.sourceDigest === artifact.manifest.source.digest
      && approvedRequest.schema.targetDigest === schema.digest && approvedRequest.configDigest === schema.configDigest,
    'The complete release request differs from the provider binding.');
  }
  for (const token of [credentials.github, credentials.vercel, ...(activation ? [] : [credentials.bypass])]) {
    if (!/^[\x21-\x7e]{16,512}$/.test(token)) throw new Error('Required environment secret is absent or invalid.');
  }
  if (!/^[a-f0-9]{64}$/.test(credentials.bearer)) throw new Error('Required application secret is absent or invalid.');
  diagnostics?.trace?.event('provider.credentials', 'passed', 'credential-shapes-valid-values-omitted');
  const verify = () => {
    if (approvedRequest?.bridge) assertBridgeWindow(approvedRequest.bridge);
    if (activation) verifyActivationArtifact(artifact, activation.packet);
    else {
      if (!schema) throw new Error('An approved routine schema is required.');
      verifyRoutineArtifact(artifact, run, schema);
    }
  };
  verify();
  const request = (url: string, init: RequestInit = {}) => {
    const requestSignal = AbortSignal.any([signal, AbortSignal.timeout(15000)]);
    const work = async () => {
      try {
        const response = await transport(url, { ...init, redirect: 'error', signal: requestSignal });
        diagnostics?.trace?.event('http.response', 'passed', 'headers-received-body-not-yet-validated', { status: response.status, redirected: response.redirected });
        return response;
      } catch (cause) {
        diagnostics?.trace?.event('http.transport', 'failed', requestSignal.aborted ? 'timeout-or-cancel' : 'transport-error',
          { aborted: requestSignal.aborted, callerAborted: signal.aborted }, cause);
        if (requestSignal.aborted) diagnostics?.reject('timeout'); throw cause;
      }
    };
    return diagnostics ? diagnostics.guard('transport', work) : work();
  };
  async function json(url: string, token: string, init: RequestInit = {}, status = 200, maximum = 8 * 1024 * 1024): Promise<any> {
    const response = await request(url, { ...init, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json',
      Accept: 'application/json', 'X-GitHub-Api-Version': '2026-03-10', ...init.headers } });
    const parse = async () => {
      diagnostics?.trace?.check('http.status', response.status === status && !response.redirected, 'unexpected-status-or-redirect',
        { actual: response.status, expected: status, redirected: response.redirected });
      if (response.status !== status || response.redirected) { await response.body?.cancel(); throw new Error('Provider response not confirmed.'); }
      const bytes = await responseBytes(response, maximum, diagnostics?.trace);
      return diagnostics?.trace ? diagnostics.trace.sync('http.json-parse', () => JSON.parse(bytes.toString('utf8'))) : JSON.parse(bytes.toString('utf8'));
    };
    return diagnostics ? diagnostics.guard('validation', parse) : parse();
  }
  const github = (path: string, init?: RequestInit, status?: number) => {
    if (!path.startsWith('/') || path.includes('..')) throw new Error('Invalid GitHub path.');
    return json(`https://api.github.com/repos/${repository}${path}`, credentials.github, init, status);
  };
  const provider = (path: string, maximum?: number) => {
    const url = new URL(path, 'https://api.vercel.com');
    if (url.origin !== 'https://api.vercel.com') throw new Error('Invalid provider origin.');
    url.searchParams.set('teamId', artifactTarget.owner); url.searchParams.set('slug', artifactTarget.scope);
    return json(url.href, credentials.vercel, {}, 200, maximum);
  };
  async function alias(): Promise<string> {
    const domain = object(await provider(`/v9/projects/${artifactTarget.project}/domains/api.fizzyglobalco.com`));
    predicate('domain.project-binding', domain.name === 'api.fizzyglobalco.com' && domain.projectId === artifactTarget.project && domain.verified === true
      && !domain.redirect && !domain.gitBranch && !domain.customEnvironmentId, 'Unverified production domain.');
    const value = object(await provider(`/v4/aliases/api.fizzyglobalco.com?projectId=${artifactTarget.project}`));
    predicate('domain.alias-identity', value.alias === 'api.fizzyglobalco.com' && value.projectId === artifactTarget.project && deploymentId.test(value.deploymentId)
      && (value.deployment == null || object(value.deployment).id === value.deploymentId)
      && !value.deletedAt && !value.redirect && !value.microfrontends, 'Unverified production alias.');
    return value.deploymentId;
  }
  async function routineJournal(journal: number): Promise<void> {
    if (!schema || !numeric(journal)) throw new Error('Routine release binding is absent.');
    const entry = object(await github(`/deployments/${journal}`)), payload = object(entry.payload);
    if (entry.id !== journal || entry.sha !== run.revision || entry.task !== task || entry.environment !== 'be-production'
      || payload.version !== 1 || payload.run !== run.run || payload.revision !== run.revision || payload.tree !== run.tree
      || payload.migrationPacket !== (schema.strictPacketDigest ?? schema.migration?.digest) || payload.artifact !== artifact.digest
      || payload.sourceDigest !== artifact.manifest.source.digest || payload.migrationDigest !== schema.digest
      || payload.configDigest !== expectedConfigDigest || payload.requestDigest !== schema.requestDigest
      || (approvedRequest !== undefined && canonical(payload.releaseRequest) !== canonical(approvedRequest))
      || payload.project !== artifactTarget.project) throw new Error('Routine journal identity differs.');
    if (approvedRequest?.continuation) {
      const expected = continuationMarker(approvedRequest.continuation);
      if (!schema.heldExecution || canonical(payload.heldContinuation) !== canonical(expected)) {
        throw new Error('Held continuation linked execution marker differs.');
      }
    }
  }
  function continuationMarker(approval: EtsyContinuationApproval) {
    return { version: 1, kind: approval.kind, incident: heldEtsyIncident.run,
      key: continuationClaimKey(approval), originalJournal: heldEtsyIncident.journal, originalPacket: heldEtsyIncident.packetDigest,
      ackDigest: heldEtsyIncident.ackDigest, receiptZipDigest: heldEtsyIncident.receiptZipDigest,
      approvalDigest: schema!.strictPacketDigest, execution: schema!.heldExecution,
      ...(continuationReplacement(approval) ? { stoppedDisposition: stoppedEtsyContinuation,
        replacement: continuationReplacement(approval) } : {}),
      ...(['readiness-etsy-continuation', 'promote-etsy-recovery'].includes(approval.kind) ? { readinessDisposition: stoppedReadinessContinuation } : {}),
      ...(approval.kind === 'promote-etsy-recovery' ? { committedDisposition: committedEtsyContinuation } : {}) };
  }
  async function historicalPredecessor(admission: HistoricalAdmission): Promise<string> {
    const expected = admission.marker.predecessor, observedAlias = await alias();
    predicate('reservation.predecessor-alias', observedAlias === expected.id
      || (recovery && observedAlias === continuationReplacement(approvedRequest!.continuation!)!.id), 'Historical handoff predecessor alias differs.');
    const source = object(await github(`/commits/${expected.revision}`));
    predicate('reservation.predecessor-source', source.sha === expected.revision && object(object(source.commit).tree).sha === expected.tree,
      'Historical handoff predecessor source differs.');
    const deployed = object(await provider(`/v13/deployments/${expected.id}`)), meta = object(deployed.meta);
    predicate('reservation.predecessor-identity', deployed.id === expected.id && deployed.projectId === artifactTarget.project
      && deployed.ownerId === artifactTarget.owner && deployed.target === 'production' && deployed.readyState === 'READY' && !deployed.gitSource
      && canonical(deployed.regions) === canonical(['icn1']) && meta.sourceCommit === expected.revision
      && meta.sourceDigest === expected.sourceDigest && meta.artifactSha256 === expected.artifactDigest,
    'Historical handoff predecessor identity differs.');
    if (admission.artifact) {
      const roots = normalizeManualArchive(await provider(`/v6/deployments/${expected.id}/files`));
      const uid = uploadedCandidatePartition(roots);
      verifyCandidateArchive(await provider(`/v8/deployments/${expected.id}/files/${uid}`, 350 * 1024 * 1024), uid, admission.artifact);
    }
    const http = async (url: string, init: RequestInit = {}) => {
      const response = await request(url, init), path = new URL(url).pathname;
      const authorized = init.method !== 'OPTIONS' && ['/health/live', '/health/ready'].includes(path)
        && new Headers(init.headers).get('authorization') === `Bearer ${credentials.bearer}` && ![401, 403].includes(response.status);
      const matches = response.headers.get('x-activation-config-digest') === (authorized ? expected.configDigest : null);
      if (!matches) await response.body?.cancel();
      predicate('reservation.predecessor-runtime', matches, 'Historical handoff predecessor runtime digest differs.');
      if (transition) {
        const mode = approvedRequest?.mode === 'versioned-migration' ? transition.mode : null;
        const matchesProvisioning = response.headers.get('x-app-account-provisioning') === (authorized ? 'hosted-v1' : null)
          && response.headers.get('x-app-schema-mode') === (authorized ? mode : null)
          && (!authorized || privateProvisioningHealth(response));
        if (!matchesProvisioning) await response.body?.cancel();
        predicate('reservation.fulfillment-predecessor', matchesProvisioning, 'Registered predecessor provisioning or schema mode differs.');
      }
      return response;
    };
    if (!recovery) await checkHostedHttp('https://api.fizzyglobalco.com', 'https://app.fizzyglobalco.com', credentials.bearer, http, 'current', diagnostics?.trace);
    predicate('reservation.predecessor-alias-stable', await alias() === observedAlias, 'Historical handoff predecessor alias changed.');
    return observedAlias;
  }
  const operations: ActivationProvider & RoutineProvider = {
    async currentMain() {
      const commit = object(await github('/commits/main'));
      predicate('source.current-main-revision', commit.sha === run.revision, 'Run no longer identifies current main.');
      predicate('source.current-main-tree', object(object(commit.commit).tree).sha === run.tree, 'Run no longer identifies current main.');
    },
    async preflight() {
      await vercelDeployment({ VERCEL_TOKEN: credentials.vercel, VERCEL_PROJECT_ID: artifactTarget.project,
        VERCEL_SCOPE: artifactTarget.scope, VERCEL_TEAM_ID: artifactTarget.owner, REPOSITORY: `https://github.com/${repository}`,
        DEPLOYMENT_TARGET: 'production', PREVIEW_ACCESS_KEY: credentials.bearer, API_ORIGIN: 'https://api.fizzyglobalco.com',
        BROWSER_ORIGIN: 'https://app.fizzyglobalco.com' }, artifact, transport, diagnostics?.trace).preflight(signal);
      if (approvedRequest?.bridge) {
        const metadata = object(await provider(`/v10/projects/${artifactTarget.project}/env?decrypt=false`));
        if (!Array.isArray(metadata.envs) || metadata.envs.some((entry: unknown) => object(entry).key === 'APP_ACCOUNT_PROVISIONING_KEY')) {
          throw new Error('Bridge runtime inventory must exclude provisioning authority.');
        }
        currentAppMetadata(metadata, Object.fromEntries([...activationRuntimeKeys, 'APP_ACTIVATION_CONFIG_DIGEST'].map(key => [key, 'inventory-only'])));
      }
      return alias();
    },
    async reserve() {
      diagnostics?.at('reserve', 'unresolved-prior');
      const scan = async (): Promise<HistoricalItem[]> => {
        const history: HistoricalItem[] = [], ids = new Set<number>();
        // Every unresolved intent survives runner loss. No reset, retry, auto-merge or implicit unlock.
        for (let page = 1; ; page++) {
          if (page > 20) throw new Error('Journal exceeds bounded reconciliation window.');
          const entries: unknown = await github(`/deployments?task=${encodeURIComponent(task)}&environment=be-production&per_page=100&page=${page}`);
          if (!Array.isArray(entries) || entries.length > 100) throw new Error('Durable intent history is unavailable.');
          for (const raw of entries) {
            const entry = object(raw);
            if (!numeric(entry.id) || ids.has(entry.id) || entry.task !== task || entry.environment !== 'be-production') throw new Error('Journal identity differs.');
            ids.add(entry.id);
            if (approvedRequest?.bridge && entry.payload?.releaseRequest?.mode === 'team-bridge-install') {
              throw new Error('A Team bridge claim already exists; reconcile it without another install.');
            }
            if (approvedRequest?.continuation && continuationReplacement(approvedRequest.continuation) && isFailedReplacementReservation(entry)) {
              throw new Error('Failed replacement dispatch has a durable reservation; no replay.');
            }
            if (approvedRequest?.continuation && entry.payload && Object.hasOwn(entry.payload, 'heldContinuation')
              && !(continuationReplacement(approvedRequest.continuation) && schema?.held?.stopped
                && entry.id === stoppedEtsyContinuation.journal && canonical(entry) === canonical(schema.held.stopped.record))
              && !(readiness && schema?.held?.readinessStopped
                && entry.id === stoppedReadinessContinuation.journal && canonical(entry) === canonical(schema.held.readinessStopped.record))
              && !(recovery && schema?.held?.committed
                && entry.id === committedEtsyContinuation.journal && canonical(entry) === canonical(schema.held.committed.record))) {
              throw new Error('Held continuation already has a durable or uncertain claim; no replay.');
            }
            if (schema && (entry.payload?.requestDigest === schema.requestDigest
              || (schema.strictPacketDigest && entry.payload?.migrationPacket === schema.strictPacketDigest))) {
              if (diagnostics && entry.payload?.requestDigest === schema.requestDigest) {
                await routineJournal(entry.id);
                const history: unknown = await github(`/deployments/${entry.id}/statuses?per_page=100`);
                if (!Array.isArray(history) || history.length >= 100) throw new Error('Unconfirmed retained outcome.');
                const descriptions = history.map(value => {
                  const status = object(value);
                  if (!['in_progress', 'success', 'error'].includes(status.state)
                    || typeof status.description !== 'string' || status.description.length > 140
                    || !/^(?:bridge:history-(?:before|candidate|final):(?:intent|receipt):[a-f0-9]{64}|strict:(?:(?:reserved|accepted):[a-f0-9]{64}|(?:history|held-create|pre-sql-check|sql-apply|post-sql-check|promote-only|final-domain-ack):(?:intent|receipt):[a-f0-9]{64}|unresolved)|(?:ack|promoting|accepted|unresolved):dpl_[A-Za-z0-9]{1,124}|migration_(?:intent|committed):[a-f0-9]{64}|create_intent_unknown_until_acknowledged|unresolved_create_identity)$/.test(status.description)) {
                    throw new Error('Unconfirmed retained outcome.');
                  }
                  return status.description as string;
                });
                diagnostics.remote(descriptions);
              }
              diagnostics?.trace?.event('reservation.request-unique', 'failed', 'existing-durable-reservation-forbids-replay');
              throw new Error('This release request or strict packet already has a durable reservation.');
            }
            const statuses: unknown = await github(`/deployments/${entry.id}/statuses?per_page=1`);
            const status = Array.isArray(statuses) && statuses.length === 1 ? object(statuses[0]) : {};
            const state = ['success', 'error', 'in_progress'].includes(status.state) ? status.state as string : 'unknown';
            diagnostics?.trace?.event('reservation.prior-record', 'started', `prior-${state}`, { actualId: String(entry.id) });
            history.push({ entry, status });
          }
          if (entries.length < 100) return history;
        }
      };
      const before = await scan();
      const held = schema?.held;
      if (approvedRequest?.continuation) {
        predicate('held.origin-admission', held !== undefined && held.origin.ackDigest === heldEtsyIncident.ackDigest && schema?.heldExecution !== undefined,
          'Held continuation requires independent raw-origin proof.');
        const original = before.find(item => item.entry.id === heldEtsyIncident.journal);
        predicate('held.original-history-binding', original !== undefined && held !== undefined
          && canonical(original.entry) === canonical(held.record) && canonical(original.status) === canonical(held.statuses[0]),
        'Held original journal is absent or changed.');
        if (continuationReplacement(approvedRequest.continuation)) {
          const stopped = before.find(item => item.entry.id === stoppedEtsyContinuation.journal);
          predicate('replacement.stopped-history-binding', held?.stopped !== undefined && stopped !== undefined
            && canonical(stopped.entry) === canonical(held.stopped.record)
            && canonical(stopped.status) === canonical(held.stopped.statuses[0]), 'Stopped continuation is absent or changed.');
        } else if (held?.stopped) throw new Error('Replacement disposition cannot authorize the original continuation route.');
        if (readiness) {
          const stopped = before.find(item => item.entry.id === stoppedReadinessContinuation.journal);
          predicate('readiness.stopped-history-binding', held?.readinessStopped !== undefined && stopped !== undefined
            && canonical(stopped.entry) === canonical(held.readinessStopped.record)
            && canonical(stopped.status) === canonical(held.readinessStopped.statuses[0]), 'Readiness refusal is absent or changed.');
        } else if (held?.readinessStopped) throw new Error('Readiness disposition requires its exact successor route.');
        if (recovery) {
          const committed = before.find(item => item.entry.id === committedEtsyContinuation.journal);
          predicate('recovery.committed-history-binding', held?.committed !== undefined && committed !== undefined
            && canonical(committed.entry) === canonical(held.committed.record)
            && canonical(committed.status) === canonical(held.committed.statuses[0]), 'Committed SQL incident is absent or changed.');
        } else if (held?.committed) throw new Error('Committed SQL disposition requires its exact promote-only recovery route.');
      } else if (held) throw new Error('Held admission requires its separately typed continuation request.');
      const unresolved = held ? before.filter(item => item.entry.id !== heldEtsyIncident.journal
        && (!held.stopped || item.entry.id !== stoppedEtsyContinuation.journal)
        && (!held.readinessStopped || item.entry.id !== stoppedReadinessContinuation.journal)
        && (!held.committed || item.entry.id !== committedEtsyContinuation.journal)) : before;
      const historical = !activation && before.some(item => historicalRecordId(item.entry.id));
      predicate('held.complete-historical-lineage', !held || historical, 'Held continuation requires the complete original historical lineage.');
      for (const { entry, status } of before) {
        predicate('reservation.previous-outcome', status.state === 'success' || (!activation && historicalRecordId(entry.id))
          || (historical && approvedRequest !== undefined && (status.state === 'error' || status.state === 'in_progress')
            && entry.payload !== null && typeof entry.payload === 'object' && Object.hasOwn(entry.payload, 'historicalHandoff')),
        'A previous delivery outcome is unresolved; owner reconciliation is required.');
      }
      const proofIo = manualGithubIo(credentials.github, signal, transport, diagnostics?.trace);
      const stop = await proveSupplierStop(unresolved, approvedRequest, proofIo, signal);
      const remaining = stop ? unresolved.filter(item => item !== stop.origin) : unresolved;
      const completed = historical && approvedRequest && ['current-schema-only', 'team-bridge-install', 'versioned-migration'].includes(approvedRequest.mode)
        ? await proveCompletedRecovery(remaining, approvedRequest, proofIo, signal) : undefined;
      predicate('reservation.fulfillment-complete-lineage',
        !transition
          || (historical && completed !== undefined), 'Registered fulfillment release requires the complete accepted lineage.');
      if (stop && !completed) throw new Error('Supplier recovery requires complete historical lineage.');
      const refused = historical && approvedRequest
        ? await proveFailedAuthorizations(remaining, artifact, proofIo, signal, completed) : new Map<number, FailedAuthorizationAdmission>();
      const noEffectDispositions = [...refused.values()].filter(proof => !proof.consumed).map(proof => proof.marker);
      let admission: HistoricalAdmission | undefined, disposed = false, failed = false;
      let boundAlias: string | undefined;
      try {
        if (historical) {
          predicate('reservation.historical-request', approvedRequest?.historicalHandoffDigest === historicalHandoffDigest,
            'A bound historical handoff request is required.');
          const prove = () => proveHistoricalHandoff(remaining, approvedRequest!, proofIo, signal, refused, completed);
          admission = diagnostics?.trace ? await diagnostics.trace.boundary('reservation.historical-proof', prove) : await prove();
          for (const marker of noEffectDispositions) {
            const prior = object(before.find(item => item.entry.id === marker.journal)!.entry.payload);
            predicate('reservation.no-effect-lineage', canonical(prior.historicalHandoff) === canonical(admission.marker)
              && canonical(object(prior.releaseRequest).schema.before) === canonical(approvedRequest!.schema.before),
            'The new approved request does not succeed the verified failed authorization.');
          }
          if (held) {
            predicate('held.carried-origin-proofs', canonical(held.record.payload.historicalHandoff) === canonical(admission.marker)
              && canonical(held.record.payload.noEffectDispositions) === canonical(noEffectDispositions),
            'Held carried failed origins must retain their independently re-proved dispositions.');
          }
          boundAlias = await historicalPredecessor(admission);
          await admission.dispose(); disposed = true;
          await operations.currentMain();
          const after = await scan();
          predicate('reservation.history-stable', historicalSnapshot(before) === historicalSnapshot(after), 'Durable history changed during handoff verification.');
          predicate('reservation.predecessor-final-alias', await alias() === boundAlias, 'Historical handoff predecessor changed.');
          await admission.recheck();
          await completed?.recheck();
          for (const proof of refused.values()) await proof.recheck();
          await stop?.recheck();
          for (const item of before.filter(item => historicalRecordId(item.entry.id))) {
            diagnostics?.trace?.event('reservation.prior-record', 'passed', 'verified-historical-handoff', { actualId: String(item.entry.id) });
          }
        }
        if (held) await held.recheck();
        if (readiness && approvedRequest?.continuation) {
          if (!held?.readinessStopped) throw new Error('Readiness successor requires the complete stopped proof.');
          const packet = continuationApplication(approvedRequest.continuation);
          const probe = etsyProviderOperations(packet, heldEtsyIncident.packetDigest, held.application,
            { token: credentials.vercel, bearer: credentials.bearer, predecessorBearer: credentials.bearer,
              bypass: credentials.bypass, github: credentials.github }, signal, transport, diagnostics, approvedRequest.continuation);
          await probe.predecessor(false);
          await probe.candidate(continuationReplacement(approvedRequest.continuation)!.id, !recovery, false);
          if (recovery) predicate('recovery.preclaim-alias-stable', await alias() === boundAlias, 'Alias changed during recovery verification.');
          await held.recheck();
          predicate('readiness.final-history-stable', historicalSnapshot(before) === historicalSnapshot(await scan()),
            'History changed during preclaim candidate verification.');
          await operations.currentMain();
        }
        diagnostics?.trace?.event('reservation.prior-intents', 'passed', 'bounded-history-has-no-unresolved-or-reused-intent');
        signal.throwIfAborted();
        diagnostics?.at('reserve', 'outcome-unknown');
        try {
          const result = object(await github('/deployments', { method: 'POST', body: JSON.stringify({ ref: run.revision, task,
            environment: 'be-production', auto_merge: false, required_contexts: [], production_environment: true,
            description: 'Exact tested BE artifact delivery intent', payload: { version: 1, ...run, artifact: artifact.digest,
              sourceDigest: artifact.manifest.source.digest, migrationDigest: activation?.packet.targetDigest ?? schema!.digest,
              project: artifactTarget.project, ...(activation ? { activationPacket: activation.packetDigest, activationRun: activation.packet.runId }
                : { configDigest: expectedConfigDigest, requestDigest: schema!.requestDigest }),
              ...(approvedRequest ? { releaseRequest: approvedRequest } : {}),
              ...(held ? { heldContinuation: continuationMarker(approvedRequest!.continuation!) } : {}),
              ...(admission ? { historicalHandoff: admission.marker } : {}),
              ...(stop?.marker ? { supplierStop: stop.marker } : {}),
              ...(noEffectDispositions.length ? { noEffectDispositions } : {}),
              ...(schema?.strictPacketDigest ? { migrationPacket: schema.strictPacketDigest }
                : schema?.migration ? { migrationPacket: schema.migration.digest } : {}) } }) }, 201));
          predicate('reservation.create-acknowledgement', numeric(result.id) && result.sha === run.revision && result.task === task && result.environment === 'be-production',
            'Durable intent acknowledgement is unknown.');
          return result.id;
        } catch (cause) { diagnostics?.evidenceFailed(); throw diagnostics?.capture(cause) ?? cause; }
      } catch (cause) { failed = true; throw cause; }
      finally {
        if (admission && !disposed) {
          try { await admission.dispose(); }
          catch (cause) { diagnostics?.evidenceFailed(); if (!failed) throw cause; }
        }
      }
    },
    async record(journal, state, description) {
      if (!numeric(journal) || description.length > 140 || !/^[a-zA-Z0-9_: .-]+$/.test(description)) throw new Error('Invalid public journal status.');
      const result = object(await github(`/deployments/${journal}/statuses`, { method: 'POST', body: JSON.stringify({ state, description,
        auto_inactive: false, log_url: `https://github.com/${repository}/actions/runs/${run.run}`,
        environment_url: 'https://api.fizzyglobalco.com' }) }, 201));
      predicate('receipt.remote-status-acknowledgement', numeric(result.id) && result.state === state, 'Durable status acknowledgement is unknown.');
    },
    async confirmRoutineJournal(journal, description, state = 'in_progress') {
      await routineJournal(journal);
      const statuses: unknown = await github(`/deployments/${journal}/statuses?per_page=1`);
      predicate('receipt.remote-status-readback', Array.isArray(statuses) && statuses.length === 1 && object(statuses[0]).state === state
        && object(statuses[0]).description === description, 'Routine journal acknowledgement is unknown.');
    },
    async reconcileRoutineJournal(journal) {
      await routineJournal(journal);
      const statuses: unknown = await github(`/deployments/${journal}/statuses?per_page=100`);
      if (!Array.isArray(statuses) || statuses.length >= 100) throw new Error('Routine reconciliation exceeds its read-only bound.');
      const acknowledgedIds: string[] = [];
      for (const raw of statuses) {
        const status = object(raw);
        if (!['in_progress', 'success', 'error'].includes(status.state) || typeof status.description !== 'string'
          || status.description.length > 140
          || !/^(?:bridge:history-(?:before|candidate|final):(?:intent|receipt):[a-f0-9]{64}|strict:(?:(?:reserved|accepted):[a-f0-9]{64}|(?:history|held-create|pre-sql-check|sql-apply|post-sql-check|promote-only|final-domain-ack):(?:intent|receipt):[a-f0-9]{64}|unresolved)|(?:ack|promoting|accepted|unresolved):dpl_[A-Za-z0-9]{1,124}|migration_(?:intent|committed):[a-f0-9]{64}|create_intent_unknown_until_acknowledged|unresolved_create_identity)$/.test(status.description)) {
          throw new Error('Unconfirmed routine journal status.');
        }
        if (status.description.startsWith('ack:')) {
          const id = status.description.slice(4);
          if (!deploymentId.test(id)) throw new Error('Unconfirmed deployment acknowledgement.');
          if (!acknowledgedIds.includes(id)) acknowledgedIds.push(id);
        }
      }
      return { journal, requestDigest: schema!.requestDigest, description: statuses.length ? object(statuses[0]).description : null,
        state: statuses.length ? object(statuses[0]).state : 'unconfirmed', acknowledgedIds };
    },
    async compatiblePredecessor() {
      const bridgePrior = approvedRequest?.bridge?.policy.predecessor;
      if (!schema?.migration && !bridgePrior) throw new Error('A compatible predecessor approval is required.');
      const expected = bridgePrior ? { ...bridgePrior, artifact: bridgePrior.artifactDigest } : schema!.migration!.packet.predecessor;
      if (bridgePrior) {
        const commit = object(await github(`/commits/${bridgePrior.revision}`));
        if (commit.sha !== bridgePrior.revision || object(object(commit.commit).tree).sha !== bridgePrior.tree) {
          throw new Error('Bridge predecessor source identity differs.');
        }
      }
      predicate('predecessor.compatible-alias', await alias() === expected.id, 'Compatible predecessor alias differs.');
      const value = object(await provider(`/v13/deployments/${expected.id}`)), meta = object(value.meta);
      if (value.id !== expected.id || value.projectId !== artifactTarget.project || value.ownerId !== artifactTarget.owner
        || value.target !== 'production' || value.readyState !== 'READY' || value.gitSource
        || meta.sourceCommit !== expected.revision || meta.artifactSha256 !== expected.artifact
        || !Array.isArray(value.regions) || canonical(value.regions) !== canonical(['icn1'])) {
        throw new Error('Approved compatible predecessor identity differs.');
      }
      if (bridgePrior && meta.sourceDigest !== bridgePrior.sourceDigest) throw new Error('Bridge predecessor source digest differs.');
      await checkHostedHttp('https://api.fizzyglobalco.com', 'https://app.fizzyglobalco.com', credentials.bearer, async (url, init) => {
        const response = await request(url, init);
        if (bridgePrior && response.headers.has('x-app-schema-mode')) {
          await response.body?.cancel(); throw new Error('Bridge installation requires the approved strict predecessor.');
        }
        if (init?.method !== 'OPTIONS' && ['/health/live', '/health/ready'].includes(new URL(url).pathname)) {
          const authorized = new Headers(init?.headers).get('authorization') === `Bearer ${credentials.bearer}`;
          diagnostics?.trace?.check('predecessor.runtime-config', response.headers.get('x-activation-config-digest') === (authorized ? expected.configDigest : null),
            'runtime-digest-missing-mismatched-or-exposed-to-unauthorized-request');
          if (response.headers.get('x-activation-config-digest') !== (authorized ? expected.configDigest : null)) {
            await response.body?.cancel(); throw new Error('Compatible predecessor configuration differs.');
          }
        }
        if (approvedRequest?.mode === 'versioned-migration' && transition) {
          const authorized = init?.method !== 'OPTIONS' && ['/health/live', '/health/ready'].includes(new URL(url).pathname)
            && new Headers(init?.headers).get('authorization') === `Bearer ${credentials.bearer}`
            && ![401, 403].includes(response.status);
          if (response.headers.get('x-app-account-provisioning') !== (authorized ? 'hosted-v1' : null)
            || response.headers.get('x-app-schema-mode') !== (authorized ? transition.mode : null)
            || (authorized && !privateProvisioningHealth(response))) {
            await response.body?.cancel(); throw new Error('Fulfillment predecessor requires the approved provisioning bridge before and after SQL.');
          }
        }
        return response;
      }, 'current', diagnostics?.trace);
      if (await alias() !== expected.id) throw new Error('Compatible predecessor binding changed.');
    },
    async confirmJournal(journal, state, description) {
      if (!activation || !numeric(journal)) throw new Error('Activation journal binding is absent.');
      const entry = object(await github(`/deployments/${journal}`)), payload = object(entry.payload);
      if (entry.id !== journal || entry.sha !== run.revision || entry.task !== task || entry.environment !== 'be-production'
        || payload.activationPacket !== activation.packetDigest || payload.activationRun !== activation.packet.runId
        || payload.artifact !== artifact.digest || payload.sourceDigest !== activation.packet.sourceDigest
        || payload.migrationDigest !== activation.packet.targetDigest || payload.project !== artifactTarget.project) throw new Error('Activation journal identity differs.');
      const statuses: unknown = await github(`/deployments/${journal}/statuses?per_page=1`);
      if (!Array.isArray(statuses) || statuses.length !== 1 || object(statuses[0]).state !== state
        || object(statuses[0]).description !== description) throw new Error('Activation journal acknowledgement is unknown.');
    },
    async inspect(id) {
      verify(); if (!deploymentId.test(id)) throw new Error('Invalid deployment ID.');
      const value = await provider(`/v13/deployments/${id}`);
      return diagnostics?.trace ? diagnostics.trace.sync('candidate.identity-and-state', () => inspectCandidate(value, id, artifact, run, activation))
        : inspectCandidate(value, id, artifact, run, activation);
    },
    async attest(id) {
      verify(); if (!deploymentId.test(id)) throw new Error('Invalid deployment ID.');
      const files = await provider(`/v6/deployments/${id}/files`);
      const partition = () => {
        const source = Array.isArray(files) ? files.find(entry => entry?.name === 'src') : undefined;
        return uploadedCandidatePartition(source?.children?.[0]?.name === 'project.tgz' ? files : normalizeManualArchive(files));
      };
      const uid = diagnostics?.trace ? diagnostics.trace.sync('artifact.uploaded-partition', partition) : partition();
      const archive = await provider(`/v8/deployments/${id}/files/${uid}`, 350 * 1024 * 1024);
      if (diagnostics?.trace) diagnostics.trace.sync('artifact.uploaded-archive', () => verifyCandidateArchive(archive, uid, artifact));
      else verifyCandidateArchive(archive, uid, artifact);
    },
    async acceptFrontend(receipt, approvedDigest) {
      if (!activation || !/^[a-f0-9]{64}$/.test(approvedDigest) || sha256(canonical(receipt)) !== approvedDigest) {
        throw new Error('Separately approved final FE evidence is missing.');
      }
      const value = object(receipt), packet = activation.packet;
      const keys = ['version', 'packetDigest', 'projectId', 'deploymentId', 'origin', 'revision',
        'sourceDigest', 'configDigest', 'contractDigest', 'checks'];
      const checks = ['final-origin-login', 'current-me', 'workspace-capabilities', 'protected-routes', 'refresh',
        'local-logout', 'old-jwt-denial', 'current-negative-admission', 'cross-user-isolation', 'csrf-csp-public-regressions'];
      if (Object.keys(value).length !== keys.length || keys.some(key => !Object.hasOwn(value, key))
        || value.version !== 1 || value.packetDigest !== activation.packetDigest || value.origin !== 'https://app.fizzyglobalco.com'
        || !/^prj_[A-Za-z0-9]{1,124}$/.test(value.projectId) || value.projectId === artifactTarget.project
        || !deploymentId.test(value.deploymentId) || value.revision !== packet.feRevision
        || value.sourceDigest !== packet.feSourceDigest || value.configDigest !== packet.feConfigDigest
        || value.contractDigest !== packet.contractDigest || Object.keys(object(value.checks)).length !== checks.length
        || checks.some(key => value.checks[key] !== 'passed')) throw new Error('Final FE acceptance evidence differs.');
      const project = object(await provider(`/v9/projects/${value.projectId}`));
      if (project.id !== value.projectId || project.name !== 'esty-admin' || project.accountId !== artifactTarget.owner
        || project.framework !== 'nextjs' || project.rootDirectory !== 'apps/web') throw new Error('FE project identity is unverified.');
      const deployed = object(await provider(`/v13/deployments/${value.deploymentId}`));
      const meta = object(deployed.meta);
      if (deployed.id !== value.deploymentId || deployed.projectId !== value.projectId || deployed.ownerId !== artifactTarget.owner
        || deployed.target !== 'production' || deployed.readyState !== 'READY' || meta.githubCommitSha !== packet.feRevision
        || (deployed.gitSource && object(deployed.gitSource).sha !== packet.feRevision)) throw new Error('FE source/deployment identity differs.');
      const checkBinding = async () => {
        const domain = object(await provider(`/v9/projects/${value.projectId}/domains/app.fizzyglobalco.com`));
        const bound = object(await provider(`/v4/aliases/app.fizzyglobalco.com?projectId=${value.projectId}`));
        if (domain.name !== 'app.fizzyglobalco.com' || domain.projectId !== value.projectId || domain.verified !== true
          || domain.redirect || domain.gitBranch || domain.customEnvironmentId || bound.alias !== 'app.fizzyglobalco.com'
          || bound.projectId !== value.projectId || bound.deploymentId !== value.deploymentId
          || bound.deletedAt || bound.redirect || bound.microfrontends) throw new Error('FE final domain differs.');
      };
      await checkBinding();
      const response = await request('https://app.fizzyglobalco.com/login', { cache: 'no-store', credentials: 'omit' });
      const policy = response.headers.get('content-security-policy') ?? '';
      const scripts = policy.split(';').map(part => part.trim()).find(part => part.startsWith('script-src ')) ?? '';
      if (response.status !== 200 || response.redirected || !response.headers.get('content-type')?.startsWith('text/html')
        || !response.headers.get('cache-control')?.includes('no-store')
        || !/'nonce-[A-Za-z0-9+/_=-]+'/.test(scripts) || !scripts.includes("'strict-dynamic'")
        || scripts.includes("'unsafe-inline'") || scripts.includes("'unsafe-eval'")) {
        await response.body?.cancel(); throw new Error('FE final-origin public protection acceptance failed.');
      }
      await responseBytes(response, 1024 * 1024);
      await checkBinding();
    },
    async binding(id) { predicate('domain.same-deployment', await alias() === id, 'Production alias changed.'); },
    async http(origin, candidate) {
      if (candidate ? !/^https:\/\/[a-z0-9-]+\.vercel\.app$/.test(origin) : origin !== 'https://api.fizzyglobalco.com') throw new Error('Invalid acceptance origin.');
      await checkHostedHttp(origin, 'https://app.fizzyglobalco.com', credentials.bearer, async (url, init) => {
        const response = await request(url, { ...init,
          headers: { ...init?.headers, ...(candidate && !activation ? { 'x-vercel-protection-bypass': credentials.bypass } : {}) } });
        const provisioningHealth = init?.method !== 'OPTIONS' && ['/health/live', '/health/ready'].includes(new URL(url).pathname)
          && new Headers(init?.headers).get('authorization') === `Bearer ${credentials.bearer}`
          && response.status !== 401 && response.status !== 403;
        if (response.headers.get('x-app-account-provisioning') !==
          (provisioningHealth ? approvedRequest?.accountProvisioning ?? null : null)) {
          await response.body?.cancel();
          diagnostics?.reject('configuration-mismatch');
          throw new Error('Account provisioning requires matching independent release authority.');
        }
        if (provisioningHealth && approvedRequest?.accountProvisioning === 'hosted-v1' && !privateProvisioningHealth(response)) {
          await response.body?.cancel();
          diagnostics?.reject('configuration-mismatch');
          throw new Error('Account provisioning health requires private, no-store cache protection.');
        }
        // Transitional ready200 is predecessor compatibility, never evidence that
        // an ordinary candidate's packaged manifest equals the live DB history.
        const expectedSchemaMode = approvedRequest?.bridge ? 'team-schema-bridge'
          : approvedRequest?.schemaCompatibility ? transition?.mode : null;
        if (response.headers.get('x-app-schema-mode') !== (provisioningHealth ? expectedSchemaMode : null)) {
          await response.body?.cancel();
          diagnostics?.reject('configuration-mismatch');
          throw new Error('Schema transition requires separate installation authority.');
        }
        if (activation && init?.method !== 'OPTIONS' && ['/health/live', '/health/ready'].includes(new URL(url).pathname)) {
          const authorized = new Headers(init?.headers).get('authorization') === `Bearer ${credentials.bearer}`;
          const expected = activation.phase === 'bridge' ? activation.packet.bridgeConfigDigest : activation.packet.appConfigDigest;
          if (response.headers.get('x-activation-config-digest') !== (authorized ? expected : null)) {
            await response.body?.cancel(); throw new Error('Actual runtime configuration attestation differs.');
          }
        }
        if (!activation) {
          const authorizedHealth = init?.method !== 'OPTIONS' && ['/health/live', '/health/ready'].includes(new URL(url).pathname)
            && new Headers(init?.headers).get('authorization') === `Bearer ${credentials.bearer}`
            && response.status !== 401 && response.status !== 403;
          diagnostics?.trace?.check('http.runtime-config', response.headers.get('x-activation-config-digest') === (authorizedHealth ? expectedConfigDigest : null),
            'runtime-digest-missing-mismatched-or-exposed-to-unauthorized-request', { authorizedHealth, candidate });
          if (response.headers.get('x-activation-config-digest') !== (authorizedHealth ? expectedConfigDigest : null)) {
            await response.body?.cancel();
            diagnostics?.reject('configuration-mismatch');
            throw new Error('Actual routine runtime configuration attestation differs.');
          }
        }
        return response;
      }, 'current', diagnostics?.trace);
    },
  };
  return diagnostics ? diagnostics.operations('provider', operations) : operations;
}
