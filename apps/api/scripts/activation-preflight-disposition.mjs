import { createHash } from 'node:crypto';
import { crc32, gunzipSync, inflateRawSync } from 'node:zlib';
import { canonical, githubReader, retainedActivation, retainedHistoricalArchive } from './activation-retained.mjs';

// Shared by source-native and compiled admission. Keep module evaluation
// independent of release entrypoints, which can be awaiting this audit.
export const stoppedEtsyContinuation = Object.freeze({
  run: '45539045779', job: 138954376964, journal: 8047533931, receiptArtifact: 14988089821,
  runId: 'cca60d55-7c86-4e67-94cf-0db2a1ec911a',
  requestDigest: '7ce8bf925927cf0934886071e3c6917719ec4b0064f10b0b8a367ef260a7e598',
  approvalDigest: '774ef367d95107e25d368e0a21e44488bfad461cf30b3a6d282f7c27cae8896c',
  receiptZipDigest: '67c601ffd8982825df453b19771c4d18936f3c42e131d3bf5b9e95c505ac66ec',
  outcomeHead: '8df10f87b86089ebbb815c843a2a922d7cae39e98bf8e5195df6db5e642ca1b7',
  runDigest: 'a5a7c134b4a9a83c6fa3e6e3507a41b3259489b64db6702f2619cdce87633097',
  jobsDigest: 'e411e490d7bc965f43971aaf44278f95379345cc35c501f04f6460a75c9ea099',
  journalDigest: 'e85895772dbc86ff270eb27bf1ceec83e2744b1268d99ff67f01d45541ae37ce',
  statusesDigest: 'a5cca767f5c1e88c79e3158fb93c262626ca6552d8a5c66270fc921771224236',
});
export const stoppedReadinessContinuation = Object.freeze({
  run: '45578212592', job: 139083630289, journal: 8052686808, receiptArtifact: 15005622501,
  runId: 'fe682b20-fd2c-40bc-b3e4-ca30bd40bc23',
  requestDigest: '8ab6a021bef012cb6f1161cbc09b0230949993cc0e98405abf633420e02e101f',
  approvalDigest: 'a7db1004fadc54090286e7987bd788650e2f19813e3cc2a33de2d83c7ab9f739',
  receiptZipDigest: '4f1496fb7a2c0fb490cc37d016c82a2b7fbe183492dab0919bc98a0b8794cbdf',
  archiveDigest: '08340ee6281728a61bd8553c7ad23278b6a014f266c272ba0a0e5d40218a2f81',
  inventoryDigest: 'ba01f58ac2df67c5cbaacd9b62d27c27c667abfeb42ba2f6c8aaf326cc65b0ba',
  outcomeHead: '162d1b7678908c6d8211f8cc9a5796ebd3fc8dd34320151ff10f860f2cf94015',
  runDigest: 'cbba436de599615796f804d9e5bb20727ca150f4b26f50745cfe0e32e1f81340',
  jobsDigest: 'a0c2708b0f9de08cb44af83f38f007fafbfa9130153817c4932e9a3ca71e9b8d',
  journalDigest: 'aac14a3378462adb88f255a6bbe6838f944ed0185946c2caf1e824d2e609e26d',
  statusesDigest: 'f4134c6a71d75c10136605a2afd5435049be145dbddea3f0ff42573ddbddbd5a',
});
export const committedEtsyContinuation = Object.freeze({
  run: '45646286338', job: 139318855711, journal: 8062283972, receiptArtifact: 15037059022,
  runId: 'e3ad9cca-b798-4807-84b2-f85692ef870b',
  requestDigest: 'e5f1c9bdab175a80b1edc6a386ab58960379c3c10c80c7e78e06e03a3c7b79c3',
  approvalDigest: '54ec1e42daa022d7ed04fb357b243f0670641545d2f6148d36e4436c65c18e67',
  receiptZipDigest: '075e53413d128a306d95505ecbd7dea0ff959d0dc476276bbcf3190b6e6eb9f6',
  archiveDigest: '83f02ab81517176b982ab4d931a3b82dc042adfc5f776505e4ad80364a313cdc',
  inventoryDigest: '50129f0c620c76512a3d1419b9f11bc8b26dde38f3bf22dca769fc4179737bd4',
  outcomeHead: '848dfc5260b8abbef6ccbe1b4d96f20071087c892c1a018b19f91ae0e0e1656f',
  runDigest: '46df040e59111abc791968bceb01e23e0d7b1469c8685c9fde43fea30bc4006a',
  jobsDigest: '142b8d5501b36522a596d1e87be6285f6cc0c72f47ef79ad2569d87604219a78',
  journalDigest: 'af17631d080bf7157e2eeceba5986fdf0d21854818263ce6594e4d62cb3e3018',
  statusesDigest: '9bfa8124953c52c24892290b84abd5a4ef672b3259cd21e7e44237fc46ca7542',
  workflowDigest: 'dd53c02d120e0fd118f6da6a8821be0affaf6b1c2103f865974609bb69d2887b',
  reportDigest: '92c4981bc5fa007cd622565def122498ee23dfe59d38c9075292a0d3b137784f',
  sqlReceiptStatus: 23145193462,
});
// Owner-approved disposition of the one cold-entry failure before reservation.
// Full snapshots bind its failed claim and skipped downstream mutation steps.
export const failedReplacementDispatch = Object.freeze({
  run: '45565670368', attempt: 1, job: 139040836327,
  revision: 'aa840e9ba72d56ee4e8a17cd0c72c88c8fcb9c13',
  workflowDigest: 'db50ea3f58ee9c84f229e60c25fa88d6503d4afbf31de13c338110fff2b32b17',
  runDigest: 'c1f60bcadbae35765390200204efb9676037082a0009204a7ff7cc90e80e930d',
  jobsDigest: '156be15a30ab8ded41e939186a69aaa571728b4d15efcb21973055ae2118f510',
  artifact: 15000196718, size: 796,
  zipDigest: '39fed4ee7a7412495939fce2dd0186cbc1657c6fbe893be16eeab42c04fd75cd',
  archiveDigest: 'c0f4a4442237bdb5321f41d05c73179e65637a0a47a936cf0f208598089c8205',
  inventoryDigest: 'ec75174e19c29645fc9c7c1a8a383fe1b0bace3768a05c65d43276c9dd488abd',
});
export function isFailedReplacementReservation(entry) {
  const payload = entry?.payload;
  return String(payload?.run) === failedReplacementDispatch.run
    || String(payload?.releaseRequest?.controller?.run) === failedReplacementDispatch.run
    || String(payload?.heldContinuation?.execution?.run) === failedReplacementDispatch.run;
}
const pin = retainedActivation, task = 'deploy:esty-be-ci', environment = 'be-production';
export const failedPreflightRun = '42847325668';
const oldActivationRun = '36a0c3c3-0a74-4ccf-b6a3-8d5da26e4eed';
const oldPacketDigest = '8385563025717633d77f7a2a38e3fc26f5b7e51ab9fb2b81086eee3edde15382';
const sourceBlobs = Object.freeze({
  '.github/workflows/be-delivery.yml': 'ce6c9e94ed4d037200ae4a290891ec4591ea912f',
  'apps/api/scripts/manual-activation.mjs': '40747f1faeaec45023e7b9eaca17e22a2ed91f68',
  'apps/api/scripts/activation-retained.mjs': 'd5aac87fa09c6ac15f176b4c8e8b6d1f99b90c4c',
});
const historicalSteps = [
  'Check out the actual reviewed workflow source without persisted credentials',
  'Set the exact runtime without application installation',
  "Download only this run's verified transport relay without cross-run credentials",
  'Revalidate the selection and original archive before extraction or helper execution',
  'Bootstrap independently verified public CLI before secrets are present',
  'Prepare the explicitly approved public activation packet without credentials',
  'Reserve the shared durable production exclusion',
  'Verify exact OLD history and role prerequisites without writes',
  'Authorize bridge configuration durably', 'Configure only approved bridge Production inputs',
  'Confirm bridge configuration before any create', 'Authorize one immutable bridge candidate',
  'Create attest and promote the bridge without runtime inputs in CREATE', 'Confirm the bridge before SQL mutation',
  'Authorize role provisioning', 'Provision or verify fixed application roles', 'Confirm role outcome',
  'Authorize the ordinary two-file migration batch', 'Execute the ordinary OLD to TARGET migration runner once',
  'Verify TARGET roles effective privileges and definer without writes', 'Confirm migration and postflight before bootstrap',
  'Authorize the existing-identity bootstrap', 'Bootstrap and inspect only the approved existing identity',
  'Confirm bootstrap outcome without blind replay', 'Authorize strict app configuration independently',
  'Configure only approved strict app Production inputs', 'Confirm strict app configuration before its create',
  'Authorize one strict app candidate', 'Consume the same immutable artifact and attest actual strict runtime',
  'Confirm strict BE and retain the external FE acceptance gate',
  'Preserve private receipt modes and record the exact transferable inventory',
  'Retain sanitized receipts without secret-bearing subprocess logs',
];
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const hex = /^[a-f0-9]{64}$/, commit = /^[a-f0-9]{40}$/;
function refuse() { throw new Error('Failed-preflight disposition remains UNKNOWN; preserve all original evidence.'); }
function object(value) { if (!value || typeof value !== 'object' || Array.isArray(value)) refuse(); return value; }
function exact(value, keys) { return Object.keys(object(value)).sort().join(',') === [...keys].sort().join(','); }
function positive(value) { return Number.isSafeInteger(value) && value > 0; }
function equal(left, right) { return canonical(left) === canonical(right); }

// Bounded, in-memory archive readers: no extraction, executable members, links, traversal or ZIP64.
function zipMembers(bytes, approved, names = ['be-delivery-receipts.tar.gz', 'be-delivery-receipts.inventory-sha256', 'be-delivery-receipts.archive-sha256'], maximum = 65536, diagnostics) {
  const bounded = Buffer.isBuffer(bytes) && bytes.length <= maximum;
  diagnostics?.check('github.archive-size', bounded, 'invalid-or-oversized-archive', { bytes: Buffer.isBuffer(bytes) ? bytes.length : null, maximum });
  if (!bounded) refuse();
  const digestMatches = hash(bytes) === approved;
  diagnostics?.check('github.archive-hash', digestMatches, 'archive-digest-mismatch', { digestMatches });
  if (!digestMatches) refuse();
  const end = bytes.lastIndexOf(Buffer.from('504b0506', 'hex'));
  if (end < 0 || end + 22 > bytes.length || end + 22 + bytes.readUInt16LE(end + 20) !== bytes.length
    || bytes.readUInt16LE(end + 4) || bytes.readUInt16LE(end + 6) || bytes.readUInt16LE(end + 8) !== names.length
    || bytes.readUInt16LE(end + 10) !== names.length) refuse();
  let cursor = bytes.readUInt32LE(end + 16);
  if (cursor + bytes.readUInt32LE(end + 12) !== end) refuse();
  const files = new Map();
  for (let index = 0; index < names.length; index++) {
    if (cursor + 46 > end || bytes.readUInt32LE(cursor) !== 0x02014b50) refuse();
    const flags = bytes.readUInt16LE(cursor + 8), method = bytes.readUInt16LE(cursor + 10);
    const checksum = bytes.readUInt32LE(cursor + 16), compressed = bytes.readUInt32LE(cursor + 20), size = bytes.readUInt32LE(cursor + 24);
    const length = bytes.readUInt16LE(cursor + 28), extra = bytes.readUInt16LE(cursor + 30), comment = bytes.readUInt16LE(cursor + 32);
    const local = bytes.readUInt32LE(cursor + 42), mode = bytes.readUInt32LE(cursor + 38) >>> 16;
    if (cursor + 46 + length + extra + comment > end || flags & 1 || ![0, 8].includes(method) || size > maximum
      || (mode & 0o170000) && (mode & 0o170000) !== 0o100000 || bytes.readUInt16LE(cursor + 34)) refuse();
    const name = bytes.subarray(cursor + 46, cursor + 46 + length).toString('utf8');
    if (!names.includes(name) || files.has(name) || local + 30 > bytes.length || bytes.readUInt32LE(local) !== 0x04034b50
      || bytes.readUInt16LE(local + 6) !== flags || bytes.readUInt16LE(local + 8) !== method) refuse();
    const localNameLength = bytes.readUInt16LE(local + 26), localExtra = bytes.readUInt16LE(local + 28);
    const start = local + 30 + localNameLength + localExtra;
    if (bytes.subarray(local + 30, local + 30 + localNameLength).toString('utf8') !== name || start + compressed > cursor) refuse();
    const payload = bytes.subarray(start, start + compressed);
    const decoded = method === 0 ? payload : inflateRawSync(payload, { maxOutputLength: maximum });
    if (decoded.length !== size || crc32(decoded) !== checksum) refuse();
    files.set(name, decoded); cursor += 46 + length + extra + comment;
  }
  if (cursor !== end) refuse();
  return files;
}
export function validateHeldProbeArchive(bytes, approved, diagnostics) {
  const members = zipMembers(bytes, approved, ['held-app-probe.json'], 65536, diagnostics);
  return JSON.parse(members.get('held-app-probe.json').toString('utf8'));
}
export function validateRetainedArtifactArchive(bytes, diagnostics) {
  const archive = zipMembers(bytes, pin.zipDigest, ['be-release.tar.gz'], 64 * 1024 * 1024, diagnostics).get('be-release.tar.gz');
  const digestMatches = hash(archive) === pin.archiveDigest;
  diagnostics?.check('github.archive-inner-hash', digestMatches, 'inner-archive-digest-mismatch', { digestMatches });
  if (!digestMatches) refuse();
  return archive;
}
export function validateAuthorizationProducerArchive(bytes, approvedZip, diagnostics) {
  const members = zipMembers(bytes, approvedZip, ['be-release.tar.gz', 'be-release-approval.json'], 64 * 1024 * 1024, diagnostics);
  const approvalBytes = members.get('be-release-approval.json');
  if (approvalBytes.length > 65536) refuse();
  let approval;
  try { approval = JSON.parse(approvalBytes.toString('utf8')); } catch { refuse(); }
  if (canonical(approval) + '\n' !== approvalBytes.toString('utf8')) refuse();
  return { archive: members.get('be-release.tar.gz'), approval, approvalDigest: hash(approvalBytes) };
}
function receiptMembers(zip, approvedZip, expectedDirectories, acceptsFile, diagnostics, maximumTar = 65536, longNames = [], maximumZip = 65536) {
  const members = zipMembers(zip, approvedZip, undefined, maximumZip, diagnostics), compressed = members.get('be-delivery-receipts.tar.gz');
  const archiveLine = members.get('be-delivery-receipts.archive-sha256').toString('utf8');
  const inventoryLine = members.get('be-delivery-receipts.inventory-sha256').toString('utf8');
  if (!/^[a-f0-9]{64}  [^\r\n]*\/be-delivery-receipts\.tar\.gz\n$/.test(archiveLine)
    || archiveLine.slice(0, 64) !== hash(compressed) || !/^[a-f0-9]{64}\n$/.test(inventoryLine)) refuse();
  const tar = gunzipSync(compressed, { maxOutputLength: maximumTar });
  const files = new Map(), directories = new Map();
  const octal = bytes => { const text = bytes.toString('ascii').replace(/\0.*$/, '').trim(); if (!/^[0-7]+$/.test(text)) refuse(); return Number.parseInt(text, 8); };
  let cursor = 0, longName;
  while (cursor + 512 <= tar.length && tar[cursor] !== 0) {
    const header = tar.subarray(cursor, cursor + 512), size = octal(header.subarray(124, 136)), mode = octal(header.subarray(100, 108));
    const checksum = header.reduce((sum, byte, index) => sum + (index >= 148 && index < 156 ? 32 : byte), 0);
    if (checksum !== octal(header.subarray(148, 156)) || size > 65536 || cursor + 512 + size > tar.length
      || header.subarray(157, 257).some(byte => byte !== 0) || header.subarray(345, 500).some(byte => byte !== 0)) refuse();
    let name = header.subarray(0, 100).toString('utf8').replace(/\0.*$/, '');
    if (header[156] === 76) {
      const value = tar.subarray(cursor + 512, cursor + 512 + size), expanded = value.toString('utf8').replace(/\0$/, '');
      if (longName !== undefined || name !== '././@LongLink' || mode !== 0o644
        || !longNames.includes(expanded) || !value.equals(Buffer.from(`${expanded}\0`))) refuse();
      longName = expanded;
      cursor += 512 + Math.ceil(size / 512) * 512;
      continue;
    }
    if (longName !== undefined) {
      if (name !== longName.slice(0, 100) || ![0, 48].includes(header[156])) refuse();
      name = longName; longName = undefined;
    }
    if (!name.startsWith('be-receipts/')) refuse();
    const relative = name.slice('be-receipts/'.length).replace(/\/$/, ''), type = header[156];
    if (type === 53) {
      if (!expectedDirectories.some(expected => typeof expected === 'string' ? expected === relative : expected.test(relative))
        || directories.has(relative) || mode !== 0o700 || size !== 0) refuse();
      directories.set(relative, { path: relative, mode });
    } else {
      if (![0, 48].includes(type) || !acceptsFile(relative) || files.has(relative) || mode !== 0o600) refuse();
      files.set(relative, { bytes: tar.subarray(cursor + 512, cursor + 512 + size), mode });
    }
    cursor += 512 + Math.ceil(size / 512) * 512;
  }
  if (longName !== undefined || directories.size !== expectedDirectories.length || expectedDirectories.some(expected =>
    typeof expected === 'string' ? !directories.has(expected) : ![...directories.keys()].some(name => expected.test(name)))
    || tar.length - cursor < 1024 || tar.subarray(cursor).some(byte => byte !== 0)) refuse();
  const inventory = { files: [...files].sort(([a], [b]) => a.localeCompare(b, 'en')).map(([path, file]) => ({ path, mode: file.mode, size: file.bytes.length,
    sha256: hash(file.bytes), sha1: createHash('sha1').update(file.bytes).digest('hex') })), directories: [...directories.values()]
    .filter(directory => directory.path !== '').sort((a, b) => a.path.localeCompare(b.path, 'en')) };
  if (hash(canonical(inventory)) !== inventoryLine.trim()) refuse();
  return { files, directories, archiveDigest: hash(compressed), inventoryDigest: inventoryLine.trim() };
}
export function supplierMaintenanceReceipts(zip, diagnostics) {
  const report = 'migration-reports/3daa09a1-096b-4ec9-b8c5-43b38f9b5209.json';
  const names = new Set([report, 'migration-authorized.json', 'migration-outcome.json',
    'migration-reserving.json', 'migration-started.json',
    ...Array.from({ length: 5 }, (_, i) => `release-outcome-000${i}.json`)]);
  const { files } = receiptMembers(zip, supplierReceiptDigest, ['', 'migration-reports'], name => names.has(name), diagnostics);
  if (files.size !== names.size) refuse();
  const json = name => JSON.parse(files.get(name).bytes.toString('utf8'));
  return { report: json(report), authorization: json('migration-authorized.json'),
    outcome: json('migration-outcome.json'), terminal: json('release-outcome-0004.json') };
}
export const supplierReceiptDigest = '34d76cdcf89621389a52cd67c66f73acf389ffe0846b6b09b75279a2de85c136';

export function validateFailedReplacementReceiptArchive(zip, diagnostics) {
  const proof = receiptMembers(zip, failedReplacementDispatch.zipDigest, ['', 'continuation'], () => false, diagnostics);
  if (proof.files.size !== 0 || proof.archiveDigest !== failedReplacementDispatch.archiveDigest
    || proof.inventoryDigest !== failedReplacementDispatch.inventoryDigest) refuse();
  return proof;
}
// This incident has six outcome records and fourteen strict records, including
// both terminal snapshots. Never discard the last snapshot to fit a stated count.
export function validateHeldContinuationReceiptArchive(zip, diagnostics) {
  const runId = '17900717-24bf-4b64-8c1d-8e6a456412d6', base = `strict/${runId}`;
  const outcomes = Array.from({ length: 6 }, (_, index) => `release-outcome-${String(index).padStart(4, '0')}.json`);
  const fixed = ['strict/reserving.json', 'strict/reservation.json', 'strict/history.authorized.json',
    'strict/operator.lock', 'strict/active.lock', 'strict/history.remote.json', 'strict/held-create.remote.json',
    ...['history.intent', 'history.receipt', 'held-create.intent', 'held-create.receipt', 'create-ack',
      'pre-sql-check.intent', 'STOP'].map(name => `${base}/${name}.json`)];
  const expected = new Set([...outcomes, ...fixed]);
  const result = receiptMembers(zip, '47fbb0ecc25d77764f11b187d60f7b954b473e15552660886745bbc6f4c1cf64',
    ['', 'strict', base], name => expected.has(name), diagnostics);
  if (result.files.size !== 20 || [...expected].some(name => !result.files.has(name))) refuse();
  return { ...result, outcomes, runId };
}
export function validateStoppedContinuationReceiptArchive(zip, diagnostics) {
  return stoppedReceiptArchive(zip, stoppedEtsyContinuation, diagnostics);
}
export function validateReadinessContinuationReceiptArchive(zip, diagnostics) {
  const result = stoppedReceiptArchive(zip, stoppedReadinessContinuation, diagnostics);
  if (result.archiveDigest !== stoppedReadinessContinuation.archiveDigest
    || result.inventoryDigest !== stoppedReadinessContinuation.inventoryDigest) refuse();
  return result;
}
export function validateCommittedContinuationReceiptArchive(zip, diagnostics) {
  const pin = committedEtsyContinuation, base = `continuation/${pin.runId}`;
  const outcomes = Array.from({ length: 9 }, (_, index) => `release-outcome-${String(index).padStart(4, '0')}.json`);
  const fixed = ['reserving', 'reservation', 'origin', 'claim', 'history.authorized', 'history.remote',
    'pre-sql-check.remote', 'sql-apply.authorized', 'sql-apply.remote'].map(name => `continuation/${name}.json`);
  fixed.push('continuation/operator.lock', 'continuation/active.lock',
    ...['history.intent', 'history.receipt', 'pre-sql-check.intent', 'pre-sql-check.receipt',
      'sql-apply.intent', 'sql-apply.receipt', 'post-sql-check.intent', 'migration-report', 'STOP'].map(name => `${base}/${name}.json`),
    `${base}/migration-reports/c38fd912-e22f-4b8f-84fb-16036988a354.json`);
  const expected = new Set([...outcomes, ...fixed]);
  const result = receiptMembers(zip, pin.receiptZipDigest,
    ['', 'continuation', base, `${base}/migration-reports`], name => expected.has(name), diagnostics, 262144,
    [`be-receipts/${base}/migration-reports/c38fd912-e22f-4b8f-84fb-16036988a354.json`]);
  if (result.files.size !== 30 || [...expected].some(name => !result.files.has(name))
    || result.archiveDigest !== pin.archiveDigest || result.inventoryDigest !== pin.inventoryDigest) refuse();
  return { ...result, outcomes, runId: pin.runId };
}

// Completed promotion consumes the stopped lineage, not its migration effects.
// These are public immutable GitHub records and the actual retained receipt bytes.
export const completedEtsyRecovery = Object.freeze({
  journal: 8064470721, run: '45662757729', job: 139377368666, artifact: 15045209630,
  runId: '8f04b40e-050f-43a9-8893-a08a8a2fd35e',
  requestDigest: 'f16cf4a2eed1ce451e6df9f619d078247bcfb6e390ecf683155784bc7b46256f',
  approvalDigest: '82b31a3d9271640dcef684efb3e128084a03e39d66e2c98c21c1494876915832',
  workflowDigest: 'eb33cd2a2ef8885b1adb46db2126179021bc2758d4aad20bca7f46404c40b6bd',
  runDigest: '59003217f97e8cbc466a6d86de7d9b0dbb9a35afbc11f0bf8bab6cda30492d6a',
  jobsDigest: 'b217a1df29e067968beffd1744886fced3ec540dfd904adef0949a58ac960e9c',
  zipDigest: '4a5c4fd9553ab80652644f04fb9435fd9a724b2f468dbccc2ada9632d67008db',
  archiveDigest: 'a01dc1bb2f7791ce106531bad1f111b3fd1566d3459f6d967e4e92a39cdbe9c9',
  inventoryDigest: '5e01950ae1f0683ce4a9fa68b71377f73261eafddb8e42e27d73107defb899cf',
  outcomeHead: '8abded8d30edf5c5975dfaf16e07f7f4803ddbbf65fa0bb968886530488fa4cf',
  lineage: [
    [8064470721, '3c1bf1c1b480cfa5f2c49bf139d3c4199ff9b122eca180421ff5b3bb13f1c6c8', 'ef6658e16d9f848c7a40c33e8ef71653bd2a42eca4e3fc60973925fa3c9a2f88'],
    [8062283972, 'af17631d080bf7157e2eeceba5986fdf0d21854818263ce6594e4d62cb3e3018', '9bfa8124953c52c24892290b84abd5a4ef672b3259cd21e7e44237fc46ca7542'],
    [8052686808, 'aac14a3378462adb88f255a6bbe6838f944ed0185946c2caf1e824d2e609e26d', 'f4134c6a71d75c10136605a2afd5435049be145dbddea3f0ff42573ddbddbd5a'],
    [8047533931, 'e85895772dbc86ff270eb27bf1ceec83e2744b1268d99ff67f01d45541ae37ce', 'a5cca767f5c1e88c79e3158fb93c262626ca6552d8a5c66270fc921771224236'],
    [7989854763, '04ddcd749898e66e53d2140a7e43933c4787d2ea88a4f7c949b0d1e9a60757e0', '863e91807013518be4cdffc995a4b9d6d1f21cc0e26f5ea26b702e7eceb718b9'],
  ],
});

const historicalRunDigests = new Map([
  ['45106877912', 'de31affbd794d47e0be7120ae20a0460aada63fb404d42c4f31b23faa49b2c2a'],
  ...[stoppedEtsyContinuation, failedReplacementDispatch, stoppedReadinessContinuation,
    committedEtsyContinuation, completedEtsyRecovery].map(({ run, runDigest }) => [run, runDigest]),
]);
// GitHub rewrote only display_title after the maintenance workflow rename.
// Normalize that exact alias only for these pinned snapshots, never raw readback
// or archived source. Every other field remains covered by the original digest.
export function matchesPinnedHistoricalRun(run, expectedDigest) {
  if (!run || typeof run !== 'object' || Array.isArray(run) || !Number.isSafeInteger(run.id)
    || historicalRunDigests.get(String(run.id)) !== expectedDigest
    || run.workflow_id !== 404086547 || run.path !== '.github/workflows/be-delivery.yml'
    || run.name !== 'BE delivery' || !['BE delivery', 'BE maintenance'].includes(run.display_title)) return false;
  return hash(canonical(run.display_title === 'BE delivery' ? run : { ...run, display_title: 'BE delivery' })) === expectedDigest;
}

export function validateCompletedRecoveryReceiptArchive(zip, diagnostics) {
  const pin = completedEtsyRecovery, base = `continuation/${pin.runId}`;
  const outcomes = Array.from({ length: 8 }, (_, index) => `release-outcome-${String(index).padStart(4, '0')}.json`);
  const fixed = ['claim', 'origin', 'reservation', 'reserving', 'history.authorized', 'history.remote',
    'promote-only.remote', 'final-domain-ack.remote', 'committed-receipt-0', 'committed-receipt-1']
    .map(name => `continuation/${name}.json`);
  fixed.push('continuation/operator.lock', ...['history.intent', 'history.receipt', 'promote-only.intent',
    'promote-only.receipt', 'final-domain-ack.intent', 'final-domain-ack.receipt', 'migration-report',
    'promote-intent', 'promotion-observed'].map(name => `${base}/${name}.json`));
  const expected = new Set([...outcomes, ...fixed]);
  const result = receiptMembers(zip, pin.zipDigest, ['', 'continuation', base], name => expected.has(name),
    diagnostics, 524288, [], 131072);
  if (result.files.size !== 28 || [...expected].some(name => !result.files.has(name))
    || result.archiveDigest !== pin.archiveDigest || result.inventoryDigest !== pin.inventoryDigest) refuse();
  return { ...result, outcomes };
}
function stoppedReceiptArchive(zip, stopped, diagnostics) {
  const runId = stopped.runId, base = `continuation/${runId}`;
  const outcomes = Array.from({ length: 5 }, (_, index) => `release-outcome-${String(index).padStart(4, '0')}.json`);
  const fixed = ['continuation/reserving.json', 'continuation/reservation.json', 'continuation/origin.json',
    'continuation/claim.json', 'continuation/history.authorized.json', 'continuation/history.remote.json',
    'continuation/operator.lock', 'continuation/active.lock',
    ...['history.intent', 'history.receipt', 'pre-sql-check.intent', 'STOP'].map(name => `${base}/${name}.json`)];
  const expected = new Set([...outcomes, ...fixed]);
  // Both pinned five-outcome archives fit this bound; older formats keep theirs.
  const result = receiptMembers(zip, stopped.receiptZipDigest,
    ['', 'continuation', base], name => expected.has(name), diagnostics, 131072);
  if (result.files.size !== 17 || [...expected].some(name => !result.files.has(name))) refuse();
  return { ...result, outcomes, runId };
}
export function validateAuthorizationReceiptArchive(zip, approvedZip, diagnostics, readOnlyHistory = false) {
  const historyDirectory = /^strict\/[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
  const fixed = ['strict/reserving.json', 'strict/reservation.json',
    ...(readOnlyHistory ? ['strict/history.authorized.json', 'strict/operator.lock', 'strict/active.lock'] : [])];
  const result = receiptMembers(zip, approvedZip, readOnlyHistory ? ['', 'strict', historyDirectory] : ['', 'strict'], name =>
    fixed.includes(name) || /^release-outcome-\d{4}\.json$/.test(name)
    || (readOnlyHistory && /\/(?:history\.intent|STOP)\.json$/.test(name) && historyDirectory.test(name.slice(0, name.lastIndexOf('/')))), diagnostics);
  const outcomes = [...result.files.keys()].filter(name => name.startsWith('release-outcome-')).sort();
  let runId = null;
  if (readOnlyHistory) {
    const intent = [...result.files.keys()].find(name => name.endsWith('/history.intent.json'));
    if (!intent) refuse();
    const base = intent.slice(0, intent.lastIndexOf('/'));
    if (!result.directories.has(base)) refuse();
    runId = base.slice('strict/'.length);
    fixed.push(`${base}/history.intent.json`, `${base}/STOP.json`);
  }
  if (outcomes.length < 1 || outcomes.length > 256 || (readOnlyHistory && outcomes.length !== 3)
    || result.files.size !== outcomes.length + fixed.length
    || outcomes.some((name, index) => name !== `release-outcome-${String(index).padStart(4, '0')}.json`)
    || fixed.some(name => !result.files.has(name))) refuse();
  return { ...result, outcomes, runId };
}
export function validatePreflightReceiptArchive(zip, approvedZip, expected, diagnostics) {
  const { runId, packetDigest } = expected;
  if (!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(runId) || !hex.test(packetDigest)) refuse();
  const base = `activation/${runId}`, expectedFiles = [`${base}/lock.json`, `${base}/packet.json`, `${base}/reservation.json`, 'operator.lock', 'packet-input.json'];
  const { files, archiveDigest, inventoryDigest } = receiptMembers(zip, approvedZip, ['', 'activation', base], name => expectedFiles.includes(name), diagnostics);
  if (files.size !== expectedFiles.length) refuse();
  const json = name => JSON.parse(files.get(name).bytes.toString('utf8'));
  const packet = json(`${base}/packet.json`), lock = json('operator.lock'), binding = json(`${base}/lock.json`), reservation = json(`${base}/reservation.json`);
  if (hash(canonical(packet)) !== packetDigest || packet.runId !== runId || !equal(json('packet-input.json'), packet)
    || !equal(lock, { version: 1, kind: 'activation', runId, packetDigest })
    || !exact(binding, ['packetDigest', 'identity']) || binding.packetDigest !== packetDigest
    || !exact(binding.identity, ['dev', 'ino', 'size', 'mtime_ns', 'ctime_ns', 'sha256'])
    || !['dev', 'ino', 'mtime_ns', 'ctime_ns'].every(key => /^\d{1,30}$/.test(binding.identity[key]))
    || binding.identity.sha256 !== hash(files.get('operator.lock').bytes) || binding.identity.size !== files.get('operator.lock').bytes.length
    || !exact(reservation, ['packetDigest', 'journal']) || reservation.packetDigest !== packetDigest || !positive(reservation.journal)) refuse();
  return { packet, journal: reservation.journal, archiveDigest, inventoryDigest };
}
function assertIntent(entry, packet) {
  const payload = object(entry.payload);
  if (!positive(entry.id) || entry.sha !== pin.revision || entry.task !== task || entry.environment !== environment || entry.production_environment !== true
    || !exact(payload, ['version', 'revision', 'tree', 'run', 'artifact', 'sourceDigest', 'migrationDigest', 'project', 'activationPacket', 'activationRun'])
    || payload.version !== 1 || payload.revision !== pin.revision || payload.tree !== pin.tree || payload.run !== failedPreflightRun
    || payload.artifact !== pin.artifactDigest || payload.sourceDigest !== pin.sourceDigest || payload.project !== pin.project
    || payload.activationPacket !== oldPacketDigest || payload.activationRun !== oldActivationRun
    || (packet && payload.migrationDigest !== packet.targetDigest)) refuse();
}
export async function failedPreflightProof(io, intent, verifyArtifact) {
  assertIntent(intent);
  const entry = object(await io.read(`/deployments/${intent.id}`)); assertIntent(entry);
  if (!equal(entry.payload, intent.payload) || entry.id !== intent.id) refuse();
  const run = object(await io.read(`/actions/runs/${failedPreflightRun}`));
  if (String(run.id) !== failedPreflightRun || run.run_attempt !== 1 || run.status !== 'completed' || run.conclusion !== 'failure'
    || run.event !== 'workflow_dispatch' || run.head_branch !== 'main' || !commit.test(run.head_sha)
    || run.path !== pin.workflowPath || object(run.repository).full_name !== pin.repository || object(run.head_repository).full_name !== pin.repository) refuse();
  for (const [path, sha] of Object.entries(sourceBlobs)) {
    const file = object(await io.read(`/contents/${path}?ref=${run.head_sha}`));
    if (file.type !== 'file' || file.path !== path || file.sha !== sha) refuse();
  }
  const jobs = object(await io.read(`/actions/runs/${failedPreflightRun}/attempts/1/jobs?per_page=100`));
  if (!Array.isArray(jobs.jobs) || jobs.total_count !== jobs.jobs.length || jobs.jobs.length > 10
    || jobs.jobs.some(job => String(job.run_id) !== failedPreflightRun || job.run_attempt !== 1 || job.head_sha !== run.head_sha || job.status !== 'completed')) refuse();
  const activation = jobs.jobs.filter(job => job.name === 'Activate the owner-approved retained bundle');
  const retrieval = jobs.jobs.filter(job => job.name === 'Select the owner-approved retained activation bundle');
  if (activation.length !== 1 || activation[0].conclusion !== 'failure' || retrieval.length !== 1 || retrieval[0].conclusion !== 'success'
    || jobs.jobs.some(job => ![activation[0], retrieval[0]].includes(job) && job.name !== 'BE delivery accepted' && job.conclusion !== 'skipped')) refuse();
  const steps = activation[0].steps;
  if (!Array.isArray(steps) || steps.length > 100 || steps.some(step => step.status !== 'completed')
    || !equal(steps.filter(step => historicalSteps.includes(step.name)).map(step => step.name), historicalSteps)
    || !positive(activation[0].id)) refuse();
  const preflight = steps.findIndex(step => step.name === 'Verify exact OLD history and role prerequisites without writes');
  if (preflight < 0 || steps.filter(step => step.conclusion === 'failure').length !== 1 || steps[preflight].conclusion !== 'failure'
    || !steps.slice(0, preflight).some(step => step.name === 'Reserve the shared durable production exclusion' && step.conclusion === 'success')
    || steps.slice(0, preflight).some(step => step.conclusion !== 'success')) refuse();
  const retained = ['Preserve private receipt modes and record the exact transferable inventory', 'Retain sanitized receipts without secret-bearing subprocess logs'];
  if (retained.some(name => steps.filter(step => step.name === name && step.conclusion === 'success').length !== 1)
    || steps.slice(preflight + 1).some(step => !retained.includes(step.name) && !step.name.startsWith('Post ') && step.name !== 'Complete job' && step.conclusion !== 'skipped')) refuse();
  const listing = object(await io.read(`/actions/runs/${failedPreflightRun}/artifacts?per_page=100`));
  if (!Array.isArray(listing.artifacts) || listing.total_count !== listing.artifacts.length || listing.artifacts.length > 100) refuse();
  const found = listing.artifacts.filter(item => item.name === `be-delivery-receipts-${failedPreflightRun}-1`);
  if (found.length !== 1) refuse();
  const artifact = found[0];
  if (!positive(artifact.id) || artifact.expired !== false || !positive(artifact.size_in_bytes) || artifact.size_in_bytes > 65536
    || !/^sha256:[a-f0-9]{64}$/.test(artifact.digest) || String(object(artifact.workflow_run).id) !== failedPreflightRun
    || artifact.workflow_run.head_sha !== run.head_sha) refuse();
  const zip = await io.download(artifact.id), expected = { runId: oldActivationRun, packetDigest: oldPacketDigest };
  const receipt = io.diagnostics
    ? io.diagnostics.sync('github.archive.preflight', () => validatePreflightReceiptArchive(zip, artifact.digest.slice(7), expected, io.diagnostics))
    : validatePreflightReceiptArchive(zip, artifact.digest.slice(7), expected);
  if (zip.length !== artifact.size_in_bytes || receipt.journal !== entry.id) refuse();
  assertIntent(entry, receipt.packet);
  await verifyArtifact(receipt.packet);
  return { version: 1, kind: 'failed-preflight-no-effects', repository: pin.repository, environment, project: pin.project,
    workflowRun: failedPreflightRun, workflowRevision: run.head_sha, activationRun: oldActivationRun, packetDigest: oldPacketDigest,
    journal: entry.id, job: activation[0].id, artifact: pin.artifactDigest, receiptArtifact: artifact.id,
    receiptZipDigest: artifact.digest.slice(7), receiptArchiveDigest: receipt.archiveDigest, receiptInventoryDigest: receipt.inventoryDigest };
}
export function failedPreflightStatus(proof) {
  return { state: 'error', description: `failed_preflight_no_effects:${hash(canonical(proof))}`, auto_inactive: false,
    log_url: `https://github.com/${pin.repository}/actions/runs/${failedPreflightRun}`, environment_url: 'https://api.lovora.us' };
}
export function manualGithubIo(token, signal, transport = fetch, diagnostics) {
  const read = githubReader(token, signal, transport, diagnostics);
  const bounded = async (response, limit, downloadSignal, route = 'artifact-blob') => {
    const trace = downloadSignal ? diagnostics : undefined;
    trace?.check('github.download-status', response.status === 200, 'unexpected-status',
      { route, actual: response.status, expected: 200, redirected: response.redirected, bodyPresent: Boolean(response.body) });
    if (response.status === 200) {
      trace?.check('github.download-no-redirect', !response.redirected, 'unexpected-redirect', { route, redirected: response.redirected });
      if (!response.redirected) trace?.check('github.download-body-present', Boolean(response.body), 'empty-body', { route, bodyPresent: Boolean(response.body) });
    }
    if (response.status !== 200 || response.redirected || !response.body) { await response.body?.cancel(); refuse(); }
    const reader = response.body.getReader(), chunks = []; let total = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read(); if (done) break; total += value.length;
        if (total > limit) {
          trace?.event('github.download-size', 'failed', 'response-exceeds-bound', { route, actual: total, maximum: limit });
          await reader.cancel(); refuse();
        }
        chunks.push(value);
      }
    } catch (cause) {
      trace?.event('github.download-body', 'failed', downloadSignal.aborted ? 'timeout-or-cancel' : 'body-read-failed',
        { route, bytes: total, aborted: downloadSignal.aborted, callerAborted: signal.aborted }, trace.scope === 'release' ? cause : undefined);
      throw cause;
    } finally { reader.releaseLock(); }
    trace?.event('github.download-body', 'passed', 'bounded-body-read-payload-omitted', { route, bytes: total, maximum: limit });
    return Buffer.concat(chunks, total);
  };
  const options = () => ({ redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]) });
  const downloadResponse = async (url, init, route, id) => {
    const metadata = diagnostics ? { route, ...(route.startsWith('artifact-') && String(id) === pin.artifactId ? { actualId: pin.artifactId } : {}) } : undefined;
    diagnostics?.event('github.download-request', 'started', 'download-started', metadata);
    try {
      const response = await transport(url, init);
      diagnostics?.event('github.download-request', 'passed', 'response-received', { ...metadata,
        actual: response.status, redirected: response.redirected, bodyPresent: Boolean(response.body) });
      return response;
    } catch (cause) {
      diagnostics?.event('github.download-transport', 'failed', init.signal.aborted ? 'timeout-or-cancel' : 'transport-error',
        { ...metadata, aborted: init.signal.aborted, callerAborted: signal.aborted }, diagnostics?.scope === 'release' ? cause : undefined);
      throw cause;
    }
  };
  return { read, ...(diagnostics ? { diagnostics } : {}),
    async post(path, body) {
      if (!/^\/deployments(?:\/[1-9][0-9]*\/statuses)?$/.test(path)) refuse();
      const response = await transport(`https://api.github.com/repos/${pin.repository}${path}`, { ...options(), method: 'POST',
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json', 'X-GitHub-Api-Version': '2026-03-10' }, body: JSON.stringify(body) });
      if (response.status !== 201 || response.redirected) { await response.body?.cancel(); refuse(); }
      const bytes = await bounded(new Response(response.body, { status: 200 }), 65536);
      return JSON.parse(bytes.toString('utf8'));
    },
    async download(id, maximum = 65536) {
      if (!positive(id) || !Number.isSafeInteger(maximum) || maximum < 1 || maximum > 64 * 1024 * 1024) refuse();
      const redirect = await downloadResponse(`https://api.github.com/repos/${pin.repository}/actions/artifacts/${id}/zip`, { ...options(), redirect: 'manual',
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2026-03-10' } }, 'artifact-download', id);
      const location = redirect.headers.get('location');
      diagnostics?.check('github.download-redirect-status', redirect.status === 302, 'unexpected-status',
        { route: 'artifact-download', actual: redirect.status, expected: 302, redirected: redirect.redirected, locationPresent: Boolean(location) });
      if (redirect.status === 302) diagnostics?.check('github.download-location', Boolean(location), 'missing-location',
        { route: 'artifact-download', locationPresent: Boolean(location) });
      await redirect.body?.cancel();
      if (redirect.status !== 302 || !location) refuse();
      let url;
      try { url = new URL(location); }
      catch (cause) {
        diagnostics?.event('github.download-location', 'failed', 'invalid-location', { route: 'artifact-download' },
          diagnostics?.scope === 'release' ? cause : undefined); throw cause;
      }
      const allowedHost = [ '.blob.core.windows.net', '.actions.githubusercontent.com' ].some(suffix => url.hostname.endsWith(suffix));
      const safeLocation = url.protocol === 'https:' && !url.username && !url.password && !url.port && !url.hash && allowedHost;
      diagnostics?.check('github.download-host', safeLocation, 'unapproved-location', { route: 'artifact-download', allowedHost, safeLocation });
      if (!safeLocation) refuse();
      const blobOptions = options();
      return bounded(await downloadResponse(url.href, blobOptions, 'artifact-blob', id), maximum, blobOptions.signal);
    },
    async downloadReleaseAsset(id) {
      if (!positive(id)) refuse();
      const requestOptions = options(), retained = retainedHistoricalArchive;
      let route = 'release-asset';
      let response = await downloadResponse(`https://api.github.com/repos/${pin.repository}/releases/assets/${id}`,
        { ...requestOptions, redirect: 'manual', headers: { Authorization: `Bearer ${token}`,
          Accept: 'application/octet-stream', 'X-GitHub-Api-Version': '2026-03-10' } }, route, id);
      const statusAllowed = [200, 302].includes(response.status) && !response.redirected;
      diagnostics?.check('github.release-status', statusAllowed, 'unexpected-status-or-redirect',
        { route, actual: response.status, redirected: response.redirected, bodyPresent: Boolean(response.body) });
      if (!statusAllowed) { await response.body?.cancel(); refuse(); }
      if (response.status === 302) {
        const location = response.headers.get('location');
        diagnostics?.check('github.download-location', Boolean(location), 'missing-location', { route, locationPresent: Boolean(location) });
        await response.body?.cancel();
        if (!location) refuse();
        let url;
        try { url = new URL(location); }
        catch (cause) {
          diagnostics?.event('github.download-location', 'failed', 'invalid-location', { route },
            diagnostics?.scope === 'release' ? cause : undefined); throw cause;
        }
        const allowedHost = url.hostname === 'release-assets.githubusercontent.com';
        const safeLocation = url.protocol === 'https:' && !url.username && !url.password && !url.port && !url.hash && allowedHost;
        diagnostics?.check('github.download-host', safeLocation, 'unapproved-location', { route, allowedHost, safeLocation });
        if (!safeLocation) refuse();
        route = 'release-blob';
        response = await downloadResponse(url.href, requestOptions, route, id);
      }
      const bytes = await bounded(response, retained.size, requestOptions.signal, route);
      const sizeMatches = bytes.length === retained.size;
      diagnostics?.check('github.release-size', sizeMatches, 'archive-size-mismatch', { route, actual: bytes.length, expected: retained.size });
      if (!sizeMatches) refuse();
      const digestMatches = hash(bytes) === retained.zipDigest;
      diagnostics?.check('github.release-hash', digestMatches, 'archive-digest-mismatch', { route, digestMatches });
      if (!digestMatches) refuse();
      return bytes;
    },
  };
}
export async function reserveManualActivation(bundle, inputs, signal, transport, currentMain) {
  const io = manualGithubIo(inputs.GITHUB_TOKEN, signal, transport);
  if (bundle.context.workflow.run === failedPreflightRun || bundle.packet.runId === oldActivationRun || bundle.context.packetDigest === oldPacketDigest) refuse();
  await currentMain();
  for (let page = 1; ; page++) {
    if (page > 20) refuse();
    const entries = await io.read(`/deployments?task=${encodeURIComponent(task)}&environment=${environment}&per_page=100&page=${page}`);
    if (!Array.isArray(entries) || entries.length > 100) refuse();
    for (const entry of entries) {
      if (!positive(entry.id) || entry.task !== task || entry.environment !== environment || object(entry.payload).project !== pin.project
        || entry.payload.run === bundle.context.workflow.run || entry.payload.activationRun === bundle.packet.runId
        || entry.payload.activationPacket === bundle.context.packetDigest) refuse();
      const statuses = await io.read(`/deployments/${entry.id}/statuses?per_page=100`);
      if (!Array.isArray(statuses) || !statuses.length) refuse();
      if (statuses[0].state === 'success') continue;
      if (statuses.length !== 1 || statuses[0].state !== 'error') refuse();
      const proof = await failedPreflightProof(io, entry, packet => bundle.modules.journal.verifyActivationArtifact(bundle.artifact, packet));
      const expected = failedPreflightStatus(proof);
      if (!positive(statuses[0].id) || statuses[0].description !== expected.description || statuses[0].log_url !== expected.log_url) refuse();
    }
    if (entries.length < 100) break;
  }
  await currentMain(); signal.throwIfAborted();
  const packet = bundle.packet;
  const result = object(await io.post('/deployments', { ref: pin.revision, task, environment, auto_merge: false, required_contexts: [], production_environment: true,
    description: 'Exact tested BE artifact delivery intent', payload: { version: 1, revision: pin.revision, tree: pin.tree, run: bundle.context.workflow.run,
      artifact: pin.artifactDigest, sourceDigest: pin.sourceDigest, migrationDigest: packet.targetDigest, project: pin.project,
      activationPacket: bundle.context.packetDigest, activationRun: packet.runId } }));
  if (!positive(result.id) || result.sha !== pin.revision || result.task !== task || result.environment !== environment) refuse();
  return result.id;
}
