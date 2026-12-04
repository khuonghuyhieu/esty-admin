import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { activationRuntimeKeys, runtimeConfigDigest } from '../src/config/activation-config.js';
import { parseConfig } from '../src/config/config.js';
import { privateDirectory } from './private-files.mjs';
import { writeReleaseEvidence } from './release-journal.js';
import { readHiddenPassword } from './hidden-input.mjs';

export class TeamProvisioningSetupError extends Error {
  constructor() { super('Team provisioning input or private output refused; no settings or deployment changed.'); }
}
function refuse(): never { throw new TeamProvisioningSetupError(); }
export function prepareTeamProvisioningConfiguration(value: unknown): {
  version: 1; state: 'OWNER_INPUT_PENDING'; runtime: Record<string, string>;
  release: { BE_ACCOUNT_PROVISIONING_MODE: 'hosted-v1'; BE_DELIVERY_CONFIG_SHA256: string };
} {
  try {
    if (!value || typeof value !== 'object' || Array.isArray(value)) refuse();
    const input = value as Record<string, unknown>;
    if (Object.keys(input).sort().join(',') !== 'provisioningKey,runtime'
      || typeof input.provisioningKey !== 'string' || !input.runtime
      || typeof input.runtime !== 'object' || Array.isArray(input.runtime)) refuse();
    const runtime: Record<string, string> = {};
    for (const [key, item] of Object.entries(input.runtime)) {
      if ((!activationRuntimeKeys.includes(key) && key !== 'APP_ACTIVATION_CONFIG_DIGEST')
        || typeof item !== 'string' || item.length > 16384) refuse();
      runtime[key] = item;
    }
    if (runtime.API_RUNTIME !== 'vercel' || runtime.APP_SCHEMA_MODE !== 'strict'
      || runtime.APP_FOUNDATION_ENABLED !== 'true' || runtime.APP_EMAIL_ENABLED !== 'false') refuse();
    // No original file, process credentials or provider inventory is discovered.
    // A supplied prior commitment must match; the new commitment includes the raw key.
    const prior = parseConfig({ ...runtime, VERCEL: '1',
      APP_ACTIVATION_CONFIG_DIGEST: runtime.APP_ACTIVATION_CONFIG_DIGEST ?? runtimeConfigDigest(runtime) });
    for (const key of prior.etsy?.keyring.values() ?? []) key.fill(0);
    runtime.APP_ACCOUNT_PROVISIONING_MODE = 'hosted-v1';
    runtime.APP_ACCOUNT_PROVISIONING_KEY = input.provisioningKey;
    runtime.APP_ACTIVATION_CONFIG_DIGEST = runtimeConfigDigest(runtime);
    const config = parseConfig({ ...runtime, VERCEL: '1', VERCEL_ENV: 'production' });
    for (const key of config.etsy?.keyring.values() ?? []) key.fill(0);
    return { version: 1, state: 'OWNER_INPUT_PENDING', runtime, release: {
      BE_ACCOUNT_PROVISIONING_MODE: 'hosted-v1', BE_DELIVERY_CONFIG_SHA256: runtime.APP_ACTIVATION_CONFIG_DIGEST } };
  } catch { return refuse(); }
}
export function saveTeamProvisioningConfiguration(value: unknown, output: string): void {
  try {
    const prepared = prepareTeamProvisioningConfiguration(value);
    privateDirectory(dirname(resolve(output)), false);
    writeReleaseEvidence(resolve(output), prepared);
  } catch { refuse(); }
}
async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (!process.stdin.isTTY || !process.stdout.isTTY || args.length !== 2 || args[0] !== 'prepare') refuse();
  const raw = await readHiddenPassword(process.stdin, process.stdout,
    'Paste explicitly prepared runtime/provisioningKey JSON (hidden; originals are not loaded): ',
    { maxBytes: 65536, maxCharacters: 65536 });
  saveTeamProvisioningConfiguration(JSON.parse(raw), args[1]!);
  console.info('TEAM_PROVISIONING_VALIDATED_OFFLINE; OWNER_INPUT_PENDING; no injection or deployment.');
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  void main().catch(() => { console.error(new TeamProvisioningSetupError().message); process.exitCode = 1; });
}
