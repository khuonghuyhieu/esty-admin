import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { canonical, sha256 } from './artifact.js';
import { readEvidence, writeReleaseEvidence } from './release-journal.js';
import { privateDirectory } from './private-files.mjs';
import { assertBridgeWindow, bridgeHash, bridgePolicyInput, validateBridgeProposal } from './team-bridge-policy.mjs';
import { observeBridgeHttpHistory, validateBridgeHttpObservation } from './bridge-history-proof.js';
import type { BridgeHttpObservation } from './bridge-history-proof.js';
import type { ReleaseRequest, ReleaseDiagnostics, RoutinePhaseInput, DeliveryCli } from './ci-delivery.js';
import type { RoutineProvider } from './ci-provider.js';
import { officialCli } from './ci-delivery.js';
import { createProvider } from './ci-provider.js';
import { verifyRoutineArtifact } from './ci-migrations.js';

export interface BridgeProposal {
  policy: { version: 2; kind: 'team-bridge-install'; target: string; runtimeDigest: string;
    predecessor: { id: string; revision: string; tree: string; sourceDigest: string; artifactDigest: string; configDigest: string };
    history: { version: 1; kind: 'strict-predecessor-http'; origin: string; project: string; host: string; database: string; port: number } };
  policyDigest: string; start: number; expires: number; liveAfterDigest: string;
}
export const bridgePhases = ['authorize', 'history-before', 'create', 'history-candidate', 'promote', 'history-final', 'accept'] as const;
export type BridgePhase = typeof bridgePhases[number];
function refuse(): never { throw new Error('Team bridge install stopped; retain claims and reconcile without retry.'); }
export function bridgePhaseContext(env: NodeJS.ProcessEnv): { mode: string; action: string } {
  const action = env.BE_ROUTINE_ACTION ?? '', history = action.startsWith('history-');
  if (env.BE_DELIVERY_MODE !== 'team-bridge-install' || (![...bridgePhases, 'reconcile'].includes(action as BridgePhase))
    || env.BE_ROUTINE_SELECTION !== 'bridge-main' || env.BE_BRIDGE_INSTALL_ENABLED !== 'true'
    || env.GITHUB_JOB !== 'bridge_install'
    || Object.keys(env).some(key => /^(?:BE_MIGRATION_|ACTIVATION_|APP_|DATABASE_|SUPABASE_|PG|VERCEL_CONFIGURATION_TOKEN$)/.test(key))
    || env.BE_BRIDGE_HISTORY_INPUTS !== undefined || (history && env.GITHUB_TOKEN !== undefined)) refuse();
  return { mode: 'team-bridge-install', action };
}
interface PhaseReceipt { requestDigest: string; phase: BridgePhase; previous: string | null; at: number;
  id: string | null; history: BridgeHttpObservation | null }
interface Reservation { requestDigest: string; journal: number; predecessor: string }
interface HistoryGrant { requestDigest: string; journal: number; phase: BridgePhase; previous: string; at: number; authority: string }
export interface BridgePhaseOperations {
  verify(): void;
  provider?: RoutineProvider;
  cli?: DeliveryCli;
  history?(expectedAlias: string): Promise<BridgeHttpObservation>;
  pause?(): Promise<void>;
}
export async function executeBridgePhase(input: { request: ReleaseRequest; phase: BridgePhase | 'reconcile'; directory: string;
  lockDirectory: string; signal: AbortSignal; operations: BridgePhaseOperations; diagnostics?: ReleaseDiagnostics }): Promise<void> {
  const { request, phase, operations, signal, diagnostics } = input, bridge = request.bridge;
  if (!bridge || request.mode !== 'team-bridge-install' || request.migration !== null) refuse();
  validateBridgeProposal(bridge);
  const digest = sha256(canonical(request)), directory = privateDirectory(input.directory);
  const lockDirectory = privateDirectory(input.lockDirectory), lock = join(lockDirectory, 'team-bridge-install.lock');
  const stop = join(directory, 'STOP.json'), reservationFile = join(directory, 'reservation.json');
  const provider = operations.provider;
  const verify = () => { signal.throwIfAborted(); assertBridgeWindow(bridge); operations.verify(); };
  const write = (name: string, value: unknown) => {
    const persist = () => writeReleaseEvidence(join(directory, name), value);
    if (diagnostics) diagnostics.observe(persist); else persist();
  };
  const read = (name: string) => readEvidence(join(directory, name));
  const receiptPath = (current: BridgePhase) => `${current}.receipt.json`;
  let reservation: Reservation | undefined;
  let id: string | null = null;
  function confirmedReservation(): Reservation {
    const value = read('reservation.json').value as Reservation;
    if (canonical(Object.keys(value).sort()) !== canonical(['journal', 'predecessor', 'requestDigest'])
      || value.requestDigest !== digest || value.predecessor !== bridge!.policy.predecessor.id
      || !Number.isSafeInteger(value.journal) || value.journal <= 0
      || canonical(readEvidence(lock).value) !== canonical({ requestDigest: digest, directory })) refuse();
    return value;
  }
  function priorReceipts(): string | null {
    let previous: string | null = null;
    for (const current of bridgePhases.slice(0, bridgePhases.indexOf(phase as BridgePhase))) {
      const entry = read(receiptPath(current)), value = entry.value as PhaseReceipt;
      if (canonical(Object.keys(value).sort()) !== canonical(['at', 'history', 'id', 'phase', 'previous', 'requestDigest'])
        || value.requestDigest !== digest || value.phase !== current || value.previous !== previous
        || !Number.isSafeInteger(value.at) || value.at < bridge!.start || value.at > Date.now()) refuse();
      if (current.startsWith('history-')) {
        const expectedAlias = current === 'history-final' ? id! : bridge!.policy.predecessor.id;
        const proof = validateBridgeHttpObservation(value.history, bridge!.policy, expectedAlias);
        const issued = authorization(current, value.previous!, false);
        if (proof.startedAt < issued.at || proof.completedAt > value.at) refuse();
      } else if (value.history !== null) refuse();
      if (bridgePhases.indexOf(current) >= bridgePhases.indexOf('create')) {
        if (!value.id || !/^dpl_[A-Za-z0-9]{1,124}$/.test(value.id) || (id !== null && id !== value.id)) refuse();
        id = value.id;
      } else if (value.id !== null) refuse();
      previous = entry.identity.sha256;
    }
    return previous;
  }
  function finish(previous: string | null, history: BridgeHttpObservation | null = null): string {
    verify();
    write(receiptPath(phase as BridgePhase), { requestDigest: digest, phase, previous, at: Date.now(), id, history });
    return read(receiptPath(phase as BridgePhase)).identity.sha256;
  }
  async function record(description: string, state: 'in_progress' | 'success' = 'in_progress') {
    if (!provider || !reservation) refuse();
    await provider.record(reservation.journal, state, description);
    await provider.confirmRoutineJournal(reservation.journal, description, state);
    verify();
  }
  async function grant(next: BridgePhase, previous: string) {
    if (!reservation) refuse();
    const value: HistoryGrant = { requestDigest: digest, journal: reservation.journal, phase: next,
      previous, at: Date.now(), authority: bridge!.policyDigest };
    await record(`bridge:${next}:intent:${bridgeHash(value)}`);
    write(`${next}.authorized.json`, value);
  }
  function authorization(current: BridgePhase, previous: string, fresh: boolean): HistoryGrant {
    const value = read(`${current}.authorized.json`).value as HistoryGrant;
    if (canonical(Object.keys(value).sort()) !== canonical(['at', 'authority', 'journal', 'phase', 'previous', 'requestDigest'])
      || value.requestDigest !== digest || value.journal !== reservation?.journal || value.phase !== current
      || value.previous !== previous || value.authority !== bridge!.policyDigest
      || !Number.isSafeInteger(value.at) || value.at > Date.now() || value.at < bridge!.start
      || (fresh && Date.now() - value.at > 60000)) refuse();
    return value;
  }
  async function consumeHistory(current: BridgePhase) {
    if (!provider || !reservation) refuse();
    const entry = read(receiptPath(current)), value = entry.value as PhaseReceipt;
    if (!value.previous || Date.now() - value.at > 60000) refuse();
    const auth = authorization(current, value.previous, false);
    await provider.confirmRoutineJournal(reservation.journal, `bridge:${current}:intent:${bridgeHash(auth)}`);
    await record(`bridge:${current}:receipt:${entry.identity.sha256}`);
  }
  async function candidate(final: boolean) {
    if (!provider || !id) refuse();
    verify();
    const actual = await provider.inspect(id);
    if (!actual.ready) refuse();
    await provider.attest(id);
    await provider.http(final ? 'https://api.fizzyglobalco.com' : actual.origin, !final);
    await provider.binding(final ? id : bridge!.policy.predecessor.id);
    verify();
  }
  if (phase === 'reconcile') {
    // Observation only, even after STOP. No local marker or remote status mutation.
    if (!provider || !existsSync(reservationFile)) refuse();
    reservation = confirmedReservation();
    console.info(JSON.stringify({ status: 'read-only-reconciliation',
      ...await provider.reconcileRoutineJournal(reservation.journal), nextAction: 'inspect-retained-evidence' }));
    return;
  }
  try {
    verify();
    if (existsSync(stop) || !bridgePhases.includes(phase)) refuse();
    if (phase === 'authorize') {
      if (!provider || operations.history || operations.cli) refuse();
      // Fixed target claim independent of caller receipt directory; never removed on failure or success.
      writeReleaseEvidence(lock, { requestDigest: digest, directory });
      write('authorize.intent.json', { requestDigest: digest });
      await provider.currentMain();
      if (await provider.preflight() !== bridge.policy.predecessor.id) refuse();
      await provider.compatiblePredecessor(); verify();
      const journal = await provider.reserve();
      reservation = { requestDigest: digest, journal, predecessor: bridge.policy.predecessor.id };
      write('reservation.json', reservation);
      await provider.binding(reservation.predecessor);
      await grant('history-before', finish(null));
      return;
    }
    reservation = confirmedReservation();
    const previous = priorReceipts();
    if (!previous) refuse();
    // O_EXCL consumes the phase before any external action, including read-only observations.
    write(`${phase}.intent.json`, { requestDigest: digest, previous });
    if (phase.startsWith('history-')) {
      if (!operations.history || provider || operations.cli) refuse();
      const issued = authorization(phase, previous, true);
      diagnostics?.at('history', 'history-mismatch');
      const expectedAlias = phase === 'history-final' ? id! : bridge.policy.predecessor.id;
      const observation = validateBridgeHttpObservation(await operations.history(expectedAlias), bridge.policy, expectedAlias);
      if (observation.startedAt < issued.at || observation.completedAt > Date.now()) refuse();
      finish(previous, observation); return;
    }
    if (!provider || operations.history) refuse();
    await provider.currentMain(); verify();
    if (phase === 'create') {
      await consumeHistory('history-before');
      if (!operations.cli) refuse();
      if (await provider.preflight() !== reservation.predecessor) refuse();
      await provider.compatiblePredecessor(); verify();
      if (Date.now() - (read(receiptPath('history-before')).value as PhaseReceipt).at > 60000) refuse();
      await record('create_intent_unknown_until_acknowledged');
      await provider.binding(reservation.predecessor); await provider.currentMain(); verify();
      diagnostics?.at('create', 'outcome-unknown'); diagnostics?.submitted('create');
      const result = await operations.cli.create();
      try {
        const candidate = JSON.parse(result.stdout).deployment?.id;
        if (typeof candidate === 'string' && /^dpl_[A-Za-z0-9]{1,124}$/.test(candidate)) id = candidate;
      } catch { /* Unknown CREATE remains fenced; never retry. */ }
      if (id) {
        diagnostics?.created(id);
        write('create-ack.json', { requestDigest: digest, id });
        await record(`ack:${id}`);
      }
      if (!id || result.code !== 0 || result.aborted) refuse();
      diagnostics?.at('candidate');
      while (!(await provider.inspect(id)).ready) {
        verify(); await (operations.pause?.() ?? delay(4000, undefined, { signal }));
      }
      await candidate(false);
      await grant('history-candidate', finish(previous)); return;
    }
    if (!id || (read('create-ack.json').value as { requestDigest: string; id: string }).requestDigest !== digest
      || (read('create-ack.json').value as { id: string }).id !== id) refuse();
    if (phase === 'promote') {
      await consumeHistory('history-candidate');
      if (!operations.cli) refuse();
      await provider.compatiblePredecessor(); await candidate(false);
      await provider.currentMain(); verify();
      if (Date.now() - (read(receiptPath('history-candidate')).value as PhaseReceipt).at > 60000) refuse();
      await record(`promoting:${id}`); await provider.binding(reservation.predecessor); verify();
      diagnostics?.at('promote', 'outcome-unknown'); diagnostics?.submitted('promotion');
      const result = await operations.cli.promote(id);
      if (result.code !== 0 || result.aborted) refuse();
      diagnostics?.promoted(); diagnostics?.at('domain');
      write('promotion-ack.json', { requestDigest: digest, id });
      await candidate(true);
      await grant('history-final', finish(previous)); return;
    }
    if (phase !== 'accept' || operations.cli) refuse();
    await consumeHistory('history-final');
    if (canonical(read('promotion-ack.json').value) !== canonical({ requestDigest: digest, id })) refuse();
    await candidate(true); await provider.currentMain(); verify();
    if (Date.now() - (read(receiptPath('history-final')).value as PhaseReceipt).at > 60000) refuse();
    const receipt = finish(previous);
    write('accepted.json', { requestDigest: digest, receipt, deploymentId: id, domain: 'api.fizzyglobalco.com',
      packagedDigest: request.schema.targetDigest, liveDigest: bridge.liveAfterDigest,
      historyProof: { kind: 'strict-predecessor-http', witness: bridge.policy.predecessor.id,
        receipts: ['history-before', 'history-candidate', 'history-final'].map(current => read(receiptPath(current as BridgePhase)).identity.sha256) },
      configDigest: request.configDigest, schemaMode: 'team-schema-bridge', migration: 'not-started' });
    await record(`accepted:${id}`, 'success'); diagnostics?.verified();
  } catch (cause) {
    try { if (!existsSync(stop)) write('STOP.json', { requestDigest: digest, phase, id, reconciliationRequired: true }); }
    catch { diagnostics?.evidenceFailed(); }
    if (reservation && provider) {
      await provider.record(reservation.journal, 'error', id ? `unresolved:${id}` : 'unresolved_create_identity')
        .catch(() => diagnostics?.evidenceFailed());
    }
    throw cause;
  }
}

export async function runBridgePhase(input: RoutinePhaseInput & { diagnostics: ReleaseDiagnostics }): Promise<void> {
  const { request, artifact, env, signal, diagnostics } = input, { action } = bridgePhaseContext(env);
  if (!request.bridge || bridgeHash(bridgePolicyInput(env.BE_BRIDGE_POLICY_JSON)) !== request.bridge.policyDigest) refuse();
  const schema = { digest: request.schema.targetDigest, configDigest: request.configDigest,
    requestDigest: sha256(canonical(request)), request };
  const operations: BridgePhaseOperations = {
    verify() { verifyRoutineArtifact(artifact, request.controller, schema); },
  };
  let dispose: (() => Promise<void>) | undefined;
  try {
    if (action.startsWith('history-')) {
      operations.history = expectedAlias => observeBridgeHttpHistory(request.bridge!.policy, expectedAlias, {
        vercel: env.VERCEL_TOKEN ?? '', bearer: env.BE_PREVIEW_ACCESS_KEY ?? '', bypass: env.VERCEL_AUTOMATION_BYPASS_SECRET ?? '',
      }, signal);
    } else {
      if (JSON.parse(readFileSync(resolve(input.cli, '../../package.json'), 'utf8')).version !== '65.4.0') refuse();
      operations.provider = createProvider(artifact, request.controller, schema, { github: env.GITHUB_TOKEN ?? '',
        vercel: env.VERCEL_TOKEN ?? '', bearer: env.BE_PREVIEW_ACCESS_KEY ?? '', bypass: env.VERCEL_AUTOMATION_BYPASS_SECRET ?? '' }, signal, fetch, diagnostics);
      if (action === 'create' || action === 'promote') {
        let retainedId: string | undefined;
        if (action === 'promote') {
          const ack = readEvidence(join(input.reports, 'bridge/create-ack.json')).value as { requestDigest: string; id: string };
          if (ack.requestDigest !== schema.requestDigest || !/^dpl_[A-Za-z0-9]{1,124}$/.test(ack.id)) refuse();
          retainedId = ack.id;
        }
        const cli = await officialCli(artifact, resolve(input.cli), env.VERCEL_TOKEN ?? '', signal, undefined, diagnostics, retainedId);
        operations.cli = cli; dispose = () => cli.dispose();
      }
    }
    if (!env.RUNNER_TEMP) refuse();
    await executeBridgePhase({ request, phase: action as BridgePhase | 'reconcile', directory: join(input.reports, 'bridge'),
      lockDirectory: join(env.RUNNER_TEMP, 'be-bridge-claims'), signal, operations, diagnostics });
  } finally {
    try { await dispose?.(); }
    catch (cause) { diagnostics.evidenceFailed(); throw cause; }
  }
}
