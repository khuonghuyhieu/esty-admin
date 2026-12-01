import { randomUUID } from "node:crypto";
import { currentAppMe, teamOperation, type TeamOperation } from "./app-client.ts";
import { readSessionConfig } from "./config.ts";
import { readAuthCookies } from "./cookies.ts";
import { requireCsrf, requireGeneration, requireSameOrigin } from "./csrf.ts";
import { SessionFailure } from "./errors.ts";
import { boundedJson, objectBody, type Fetcher } from "./transport.ts";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function handleTeamRequest(kind: TeamOperation["kind"], request: Request,
  memberId?: string, environment: Readonly<Record<string, string | undefined>> = process.env,
  transport: Fetcher = fetch): Promise<Response> {
  const requestId = randomUUID();
  const headers = new Headers({ "cache-control": "private, no-store", pragma: "no-cache", vary: "Cookie", "x-request-id": requestId });
  const signal = AbortSignal.any([request.signal, AbortSignal.timeout(8000)]);
  try {
    const method = kind === "roster" ? "GET" : kind === "role" ? "PATCH" : "POST";
    if (request.method !== method) { headers.set("allow", method); throw new SessionFailure(405, "invalid_request"); }
    const config = readSessionConfig(environment);
    const { context, session } = readAuthCookies(config, request.headers.get("cookie"));
    requireSameOrigin(request, config);
    if (!session) throw new SessionFailure(401, "unauthenticated");
    let operation: TeamOperation;
    if (kind === "roster") {
      const query = new URL(request.url).searchParams;
      if ([...query.keys()].some(key => !["limit", "cursor"].includes(key))
        || query.getAll("limit").length > 1 || query.getAll("cursor").length > 1
        || (query.has("limit") && (!/^[1-9]\d{0,2}$/.test(query.get("limit")!) || Number(query.get("limit")) > 100))
        || (query.has("cursor") && !uuid.test(query.get("cursor")!))) throw new SessionFailure(400, "invalid_request");
      operation = { kind, query: query.size ? `?${query}` : "" };
    } else {
      requireCsrf(request, config, context);
      const fields = kind === "create" ? ["email", "password", "displayName", "role", "idempotencyKey", "generation"]
        : kind === "reconcile" ? ["idempotencyKey", "generation"] : ["role", "revision", "generation"];
      const body = objectBody(await boundedJson(request, 16 * 1024, signal, true), fields, fields);
      requireGeneration(context, body.generation);
      if (kind === "role") {
        if (!memberId || !uuid.test(memberId) || (body.role !== "owner" && body.role !== "member")
          || typeof body.revision !== "number" || !Number.isSafeInteger(body.revision)
          || body.revision < 1 || body.revision >= 2147483647) throw new SessionFailure(400, "invalid_request");
        operation = { kind, memberId: memberId.toLowerCase(), body: { role: body.role, revision: body.revision } };
      } else {
        if (typeof body.idempotencyKey !== "string" || !uuid.test(body.idempotencyKey)) throw new SessionFailure(400, "invalid_request");
        const idempotencyKey = body.idempotencyKey.toLowerCase();
        if (kind === "reconcile") operation = { kind, body: { idempotencyKey } };
        else {
          if (typeof body.email !== "string" || body.email.length > 254 || /[\u0000-\u0020\u007f]/u.test(body.email)
            || !/^[^@]+@[^@.]+(?:\.[^@.]+)+$/u.test(body.email)
            || typeof body.password !== "string" || !body.password.isWellFormed() || body.password.length < 1 || body.password.length > 4096
            || typeof body.displayName !== "string" || !body.displayName.isWellFormed() || /[\u0000-\u001f\u007f]/u.test(body.displayName)
            || !body.displayName.trim() || Array.from(body.displayName.trim()).length > 100
            || (body.role !== "owner" && body.role !== "member")) throw new SessionFailure(400, "invalid_request");
          operation = { kind, body: { email: body.email.toLowerCase(), password: body.password,
            displayName: body.displayName.trim(), role: body.role, idempotencyKey } };
        }
      }
    }
    const me = await currentAppMe(config, session.accessToken, signal, transport);
    const capability = kind === "roster" ? "team.read" : kind === "role" ? "team.role.assign" : "team.account.create";
    if (!me.capabilities.includes(capability)) throw new SessionFailure(403, "forbidden");
    return Response.json(await teamOperation(config, session.accessToken, operation, signal, transport), { headers });
  } catch (error) {
    const failure = error instanceof SessionFailure ? error : new SessionFailure(503, "upstream_unavailable");
    headers.set("x-request-id", failure.requestId ?? requestId);
    return Response.json({ code: failure.code, requestId: failure.requestId ?? requestId }, { status: failure.status, headers });
  }
}
