import { appendFile, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";

const repository = "khuonghuyhieu/esty-admin";
const projectId = "prj_y2YXhPreVpIDZMSKsmzp7gwIMYLA";
const statusContext = "Vercel – esty-admin";
const revisionPattern = /^[a-f0-9]{40}$/;
const deploymentPattern = /^dpl_[A-Za-z0-9]{16,64}$/;
const mainUrl = `https://api.github.com/repos/${repository}/git/ref/heads/main`;
const origin = "https://app.fizzyglobalco.com";

/** @typedef {{ kind: "anonymous" } | { kind: "github-actions", token: string }} GitHubCredentials */
/** @type {GitHubCredentials} */
const anonymousCredentials = { kind: "anonymous" };

// Only code-owned labels and an HTTP status reach the CLI failure log.
class EvidenceError extends Error {
  constructor(phase, reason, httpStatus) {
    super("FE delivery evidence unavailable or rejected; no hosted acceptance recorded");
    this.diagnostic = {
      outcome: "failed", phase, reason,
      ...(Number.isInteger(httpStatus) && httpStatus >= 100 && httpStatus <= 599 ? { httpStatus } : {}),
    };
  }
}

/**
 * Only the workflow's ephemeral job token is accepted, never a user-secret input.
 * @param {Record<string, string | undefined>} environment
 * @returns {GitHubCredentials}
 */
function githubCredentials(environment) {
  if (environment.GITHUB_ACTIONS === "true") {
    if (environment.GITHUB_REPOSITORY !== repository || environment.GITHUB_EVENT_NAME !== "status") {
      throw new EvidenceError("github-credentials", "wrong-job-context");
    }
    return { kind: "github-actions", token: environment.FE_GITHUB_TOKEN ?? "" };
  }
  if (environment.FE_GITHUB_TOKEN !== undefined) throw new EvidenceError("github-credentials", "wrong-job-context");
  return anonymousCredentials;
}

/** @param {GitHubCredentials} credentials */
function mainHeaders(credentials) {
  if (credentials.kind === "anonymous") return { Accept: "application/vnd.github+json" };
  // RFC 6750 b64token syntax only; GitHub token contents and claims are opaque.
  if (credentials.kind !== "github-actions" || typeof credentials.token !== "string"
    || credentials.token.length > 4096 || !/^[A-Za-z0-9._~+\/-]+=*$/.test(credentials.token)) {
    throw new EvidenceError("github-credentials", "invalid-job-token");
  }
  return { Accept: "application/vnd.github+json", Authorization: `Bearer ${credentials.token}` };
}

/** @param {Record<string, string | undefined>} environment */
export function productionIdentity(environment = process.env) {
  if (environment.VERCEL !== "1" || environment.VERCEL_ENV !== "production") return null;
  const revision = environment.VERCEL_GIT_COMMIT_SHA;
  const deploymentId = environment.VERCEL_DEPLOYMENT_ID;
  if (environment.VERCEL_PROJECT_ID !== projectId || environment.VERCEL_GIT_PROVIDER !== "github"
    || `${environment.VERCEL_GIT_REPO_OWNER}/${environment.VERCEL_GIT_REPO_SLUG}` !== repository
    || environment.VERCEL_GIT_COMMIT_REF !== "main" || environment.VERCEL_TARGET_ENV !== "production"
    || typeof revision !== "string" || !revisionPattern.test(revision)
    || typeof deploymentId !== "string" || !deploymentPattern.test(deploymentId)) {
    throw new Error("Production FE build identity is missing or does not match the approved native Git target");
  }
  return { revision, deploymentId };
}

export function classifyStatus(event, currentMain) {
  if (event?.repository?.full_name !== repository || event.context !== statusContext) return { outcome: "skipped", reason: "unrelated-status" };
  if (!revisionPattern.test(event.sha ?? "") || !Array.isArray(event.branches)) throw new EvidenceError("status-validation", "invalid-identity");
  if (!event.branches.some(branch => branch.name === "main" && branch.commit?.sha === event.sha)) return { outcome: "skipped", reason: "not-main" };
  if (event.state === "pending") return { outcome: "skipped", reason: "pending-deployment" };
  if (!revisionPattern.test(currentMain ?? "")) throw new EvidenceError("status-validation", "main-unavailable");
  if (event.sha !== currentMain) return { outcome: "skipped", reason: "stale-source" };
  if (event.state !== "success") throw new EvidenceError("status-validation", "unsuccessful-deployment");
  let url;
  try { url = new URL(event.target_url); } catch { throw new EvidenceError("status-validation", "invalid-deployment-url"); }
  const match = /^\/khuonghuyhieu0705s-projects\/esty-admin\/([A-Za-z0-9]{16,64})$/.exec(url.pathname);
  if (url.origin !== "https://vercel.com" || url.username || url.password || url.search || url.hash || !match) throw new EvidenceError("status-validation", "wrong-deployment-target");
  return { outcome: "run", revision: event.sha, deploymentId: `dpl_${match[1]}` };
}

async function readBounded(response) {
  if (!response.body) throw new Error("Smoke response has no body");
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 256 * 1024) throw new Error("Smoke response exceeds its bound");
      chunks.push(value);
    }
    return Buffer.concat(chunks).toString("utf8");
  } finally { await reader.cancel(); }
}

async function get(url, fetcher, signal) {
  return fetcher(url, { method: "GET", credentials: "omit", redirect: "manual", cache: "no-store", signal, headers: { Accept: "text/html" } });
}

async function currentMain(fetcher, signal, credentials, phase = "main-lookup") {
  const headers = mainHeaders(credentials);
  let response;
  // Authorization is constructed only for this exact URL; redirects are never followed.
  try { response = await fetcher(mainUrl, { method: "GET", credentials: "omit", redirect: "manual", cache: "no-store", signal, headers }); }
  catch { throw new EvidenceError(phase, "transport-error"); }
  if (response.status !== 200) {
    try { await response.body?.cancel(); }
    catch { /* Cancellation cannot replace the observed HTTP refusal. */ }
    throw new EvidenceError(phase, "http-status", response.status);
  }
  try {
    const data = JSON.parse(await readBounded(response));
    if (!revisionPattern.test(data.object?.sha ?? "")) throw new Error("Invalid current main response");
    return data.object.sha;
  } catch { throw new EvidenceError(phase, "invalid-response", response.status); }
}

async function statusIdentity(event, fetcher, signal, credentials) {
  // Pending is not acceptance: validate its local identity without a ref request.
  if (event?.repository?.full_name !== repository || event.context !== statusContext || event.state === "pending") return classifyStatus(event);
  return classifyStatus(event, await currentMain(fetcher, signal, credentials));
}

/**
 * @param {object} event
 * @param {typeof fetch} fetcher
 * @param {GitHubCredentials} credentials
 */
export async function inspectStatus(event, fetcher = fetch, credentials = anonymousCredentials) {
  return statusIdentity(event, fetcher, AbortSignal.timeout(10_000), credentials);
}

/**
 * @param {object} event
 * @param {typeof fetch} fetcher
 * @param {GitHubCredentials} credentials
 */
export async function smokeProduction(event, fetcher = fetch, credentials = anonymousCredentials) {
  const signal = AbortSignal.timeout(20_000);
  const identity = await statusIdentity(event, fetcher, signal, credentials);
  if (identity.outcome !== "run") throw new Error("FE smoke is not eligible; no acceptance recorded");
  const paths = ["/", "/privacy", "/login"];
  for (const path of paths) {
    for (let attempt = 0; ; attempt++) {
      signal.throwIfAborted();
      const response = await get(`${origin}${path}`, fetcher, signal);
      const html = response.status === 200 && response.headers.get("content-type")?.startsWith("text/html");
      const matches = response.headers.get("x-lovora-revision") === identity.revision
        && response.headers.get("x-lovora-deployment") === identity.deploymentId;
      if (html && matches) {
        if (!/^<!doctype html>/i.test(await readBounded(response))) throw new Error(`FE public document missing at ${path}`);
        break;
      }
      await response.body?.cancel();
      // A success status can precede alias assignment; retry only an absent or older alias.
      if (attempt >= 5 || !(response.status === 404 || (html && !matches))) {
        throw new Error(`FE public smoke identity/status mismatch at ${path}`);
      }
      await delay(500, undefined, { signal });
    }
  }
  if (await currentMain(fetcher, signal, credentials, "main-recheck") !== identity.revision) throw new EvidenceError("main-recheck", "stale-source");
  return { outcome: "passed", revision: identity.revision, deploymentId: identity.deploymentId, paths, scope: "public-documents-only-not-session-acceptance" };
}

async function main() {
  if (!process.versions.node.startsWith("24.") || !["classify", "smoke"].includes(process.argv[2]) || !process.env.GITHUB_EVENT_PATH) throw new Error("Expected Node24 and an explicit GitHub status event");
  const raw = await readFile(process.env.GITHUB_EVENT_PATH, "utf8");
  if (Buffer.byteLength(raw) > 256 * 1024) throw new Error("Status event exceeds its bound");
  const event = JSON.parse(raw);
  const credentials = githubCredentials(process.env);
  const result = process.argv[2] === "classify" ? await inspectStatus(event, fetch, credentials) : await smokeProduction(event, fetch, credentials);
  if (process.argv[2] === "classify" && process.env.GITHUB_OUTPUT) await appendFile(process.env.GITHUB_OUTPUT, `outcome=${result.outcome}\n`);
  console.log(JSON.stringify(result));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => {
    const phase = process.argv[2] === "classify" ? "eligibility" : process.argv[2] === "smoke" ? "smoke" : "cli";
    console.error(JSON.stringify(error instanceof EvidenceError ? error.diagnostic : { outcome: "failed", phase, reason: "invalid-input-or-evidence" }));
    process.exitCode = 1;
  });
}
