import { createHash } from 'node:crypto';
import { expectedMigrations, migrationManifest } from '../generated/migrations.js';
import { bpReaderTransition, catalog911Transition, extraUrlsTransition, fulfillmentTransition, supplier79Transition, supplierTransition, transitions } from './fulfillment-transition.mjs';

export type AppSchemaMode = 'strict' | 'activation-bridge' | 'team-schema-bridge'
  | typeof transitions[number]['mode'];
export const activationSchema = Object.freeze({
  oldDigest: '243818c0ebe11bc6ea8b12b3224810c88e888b18ec30dd5bfe58394f1f209496',
  targetDigest: '149cb530551c0f0e2b734c1aa1086eac5615e01ebca152a8203490c8d93200c3',
  oldNames: Object.freeze([migrationManifest[0].name]),
  targetNames: Object.freeze(expectedMigrations),
});
const validManifest = createHash('sha256').update(JSON.stringify(migrationManifest)).digest('hex') === activationSchema.targetDigest
  && createHash('sha256').update(JSON.stringify([migrationManifest[0]])).digest('hex') === activationSchema.oldDigest;
export function assertActivationManifest(): void {
  if (!validManifest) throw new Error('The compiled activation migration identity differs.');
}
export function assertAppManifest(manifest: readonly { name: string; sha256: string }[] = migrationManifest): void {
  if (manifest.length < 3 || createHash('sha256').update(JSON.stringify(manifest.slice(0, 3))).digest('hex') !== activationSchema.targetDigest) {
    throw new Error('The activated application migration prefix differs.');
  }
  if (manifest.length >= 9) {
    if (manifest.length === 10) throw new Error('The intermediate catalog schema cannot serve application traffic.');
    const checkpoint = manifest.length === 9 ? 9 : manifest.length === 11 ? 11 : 12;
    const digest = createHash('sha256').update(JSON.stringify(manifest.slice(0, checkpoint))).digest('hex');
    if (digest !== (checkpoint === 9 ? catalog911Transition.beforeDigest
      : checkpoint === 11 ? catalog911Transition.targetDigest : extraUrlsTransition.targetDigest)) {
      throw new Error('The registered catalog migration prefix differs.');
    }
  }
  for (let index = 3; index < manifest.length; index++) {
    const entry = manifest[index]!;
    if (!/^\d{13}-[a-z0-9]+(?:-[a-z0-9]+)*$/.test(entry.name) || !/^[a-f0-9]{64}$/.test(entry.sha256)
      || entry.name.slice(0, 13) <= manifest[index - 1]!.name.slice(0, 13)) {
      throw new Error('The strict application migration sequence differs.');
    }
  }
}
// Independent T309 identities, not an automatically accepted migration prefix.
export const teamTransitionSchema = Object.freeze({
  beforeDigest: '1abeceddcc07eadf5b7929ed52a786ec8a807a73568f1e214bfab556c3859540',
  targetDigest: '0ed318b24125f9355a013da3303bd0c3cc95b78b82d072c59d732dc5b63b0dd1',
  beforeNames: Object.freeze(expectedMigrations.slice(0, 4)),
  targetNames: Object.freeze(expectedMigrations.slice(0, 5)),
});
export function assertTeamTransitionManifest(manifest: readonly { name: string; sha256: string }[] = migrationManifest): void {
  if (manifest.length !== 5
    || createHash('sha256').update(JSON.stringify(manifest)).digest('hex') !== teamTransitionSchema.targetDigest
    || createHash('sha256').update(JSON.stringify(manifest.slice(0, 4))).digest('hex') !== teamTransitionSchema.beforeDigest) {
    throw new Error('The exact Team transition migration identity differs.');
  }
}
export function assertFulfillmentBridgeManifest(): void {
  const manifest: readonly { name: string; sha256: string }[] = migrationManifest;
  if (manifest.length !== 5
    || createHash('sha256').update(JSON.stringify(manifest)).digest('hex') !== fulfillmentTransition.beforeDigest) {
    throw new Error('The fulfillment bridge requires the exact five-entry packaged manifest.');
  }
}
export function assertProvisioningManifest(manifest: readonly { name: string; sha256: string }[] = migrationManifest): void {
  const digest = createHash('sha256').update(JSON.stringify(manifest)).digest('hex');
  if (digest !== fulfillmentTransition.beforeDigest && digest !== fulfillmentTransition.targetDigest
    && digest !== supplierTransition.targetDigest && digest !== supplier79Transition.targetDigest
    && digest !== catalog911Transition.targetDigest && digest !== extraUrlsTransition.targetDigest) {
    throw new Error('The exact provisioning migration identity differs.');
  }
}
const extraUrlsTargetNames = Object.freeze([...expectedMigrations, extraUrlsTransition.migration.name]);
const validExtraUrlsManifest = Number(migrationManifest.length) === 11
  && createHash('sha256').update(JSON.stringify(migrationManifest)).digest('hex') === extraUrlsTransition.beforeDigest
  && createHash('sha256').update(JSON.stringify([...migrationManifest, extraUrlsTransition.migration])).digest('hex')
    === extraUrlsTransition.targetDigest;
export function assertExtraUrlsBridgeManifest(): void {
  if (!validExtraUrlsManifest) throw new Error('The extra URLs bridge requires the exact eleven-entry packaged manifest.');
}
const catalogTargetNames = [...expectedMigrations, ...catalog911Transition.migrations.map(entry => entry.name)];
const validCatalogManifest = Number(migrationManifest.length) === 9
  && createHash('sha256').update(JSON.stringify(migrationManifest)).digest('hex') === catalog911Transition.beforeDigest
  && createHash('sha256').update(JSON.stringify([...migrationManifest, ...catalog911Transition.migrations])).digest('hex')
    === catalog911Transition.targetDigest;
export function assertCatalogBridgeManifest(): void {
  if (!validCatalogManifest) throw new Error('The catalog bridge requires the exact nine-entry packaged manifest.');
}
const readerTargetNames = Object.freeze([...expectedMigrations, bpReaderTransition.migration.name]);
const validReaderManifest = Number(migrationManifest.length) === 7
  && createHash('sha256').update(JSON.stringify(migrationManifest)).digest('hex') === bpReaderTransition.beforeDigest
  && createHash('sha256').update(JSON.stringify([...migrationManifest, bpReaderTransition.migration])).digest('hex') === bpReaderTransition.targetDigest;
export function assertReaderBridgeManifest(): void {
  if (!validReaderManifest) throw new Error('The BP reader bridge requires the exact seven-entry packaged manifest.');
}
const supplier79Names = Object.freeze([...expectedMigrations, ...supplier79Transition.migrations.map(entry => entry.name)]);
const validSupplier79Manifest = validReaderManifest
  && createHash('sha256').update(JSON.stringify([...migrationManifest, ...supplier79Transition.migrations])).digest('hex')
    === supplier79Transition.targetDigest;
export function assertSupplier79BridgeManifest(): void {
  if (!validSupplier79Manifest) throw new Error('The supplier 7-to-9 bridge requires the exact seven-entry packaged manifest.');
}
const supplierBeforeNames = Object.freeze(expectedMigrations.slice(0, 6));
const supplierTargetNames = Object.freeze([...supplierBeforeNames, supplierTransition.migration.name]);
const validSupplierManifest = Number(migrationManifest.length) === 6
  && createHash('sha256').update(JSON.stringify(migrationManifest)).digest('hex') === supplierTransition.beforeDigest
  && createHash('sha256').update(JSON.stringify([...migrationManifest, supplierTransition.migration])).digest('hex') === supplierTransition.targetDigest;
export function assertSupplierBridgeManifest(): void {
  if (!validSupplierManifest) throw new Error('The supplier bridge requires the exact six-entry packaged manifest.');
}
const fulfillmentBeforeNames = Object.freeze(expectedMigrations.slice(0, 5));
const fulfillmentTargetNames = Object.freeze([...fulfillmentBeforeNames, fulfillmentTransition.migration.name]);
const validFulfillmentManifest = (() => {
  try { assertFulfillmentBridgeManifest(); return true; } catch { return false; }
})();
// Compute once; never hash the compiled manifest on each readiness request.
const validTeamManifest = (() => {
  try { assertTeamTransitionManifest(); return true; } catch { return false; }
})();
export function exactHistory(history: readonly { name: string }[], expected: readonly string[]): boolean {
  if (history.length !== expected.length) return false;
  for (let index = 0; index < expected.length; index++) if (history[index]!.name !== expected[index]) return false;
  return true;
}
export function readyHistory(history: readonly { name: string }[], expected: readonly string[], mode: AppSchemaMode): boolean {
  if (mode === 'strict') return expected.length !== 10 && exactHistory(history, expected);
  if (mode === extraUrlsTransition.mode) {
    return validExtraUrlsManifest && expected.length === expectedMigrations.length
      && expected.every((name, index) => name === expectedMigrations[index])
      && (exactHistory(history, expectedMigrations) || exactHistory(history, extraUrlsTargetNames));
  }
  if (mode === catalog911Transition.mode) {
    return validCatalogManifest && expected.length === expectedMigrations.length
      && expected.every((name, index) => name === expectedMigrations[index])
      && (exactHistory(history, expectedMigrations) || exactHistory(history, catalogTargetNames));
  }
  if (mode === bpReaderTransition.mode || mode === supplier79Transition.mode) {
    const combined = mode === supplier79Transition.mode;
    return (combined ? validSupplier79Manifest : validReaderManifest) && expected.length === expectedMigrations.length
      && expected.every((name, index) => name === expectedMigrations[index])
      && (exactHistory(history, expectedMigrations) || exactHistory(history, combined ? supplier79Names : readerTargetNames));
  }
  if (mode === supplierTransition.mode) {
    if (!validSupplierManifest || expected.length !== supplierBeforeNames.length
      || expected.some((name, index) => name !== supplierBeforeNames[index])) return false;
    return exactHistory(history, supplierBeforeNames) || exactHistory(history, supplierTargetNames);
  }
  if (mode === fulfillmentTransition.mode) {
    if (!validFulfillmentManifest || expected.length !== fulfillmentBeforeNames.length
      || expected.some((name, index) => name !== fulfillmentBeforeNames[index])) return false;
    return exactHistory(history, fulfillmentBeforeNames) || exactHistory(history, fulfillmentTargetNames);
  }
  if (mode === 'team-schema-bridge') {
    if (!validTeamManifest || expected.length !== teamTransitionSchema.targetNames.length
      || expected.some((name, index) => name !== teamTransitionSchema.targetNames[index])) return false;
    return exactHistory(history, teamTransitionSchema.beforeNames) || exactHistory(history, teamTransitionSchema.targetNames);
  }
  assertActivationManifest();
  if (expected.length !== activationSchema.targetNames.length
    || expected.some((name, index) => name !== activationSchema.targetNames[index])) return false;
  return exactHistory(history, activationSchema.oldNames) || exactHistory(history, activationSchema.targetNames);
}
