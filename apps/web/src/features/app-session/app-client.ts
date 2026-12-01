import { isAppError, isAppMe, isAppMember, isAppMemberPage, isAppAccountResult, type AppMe } from "./model.ts";
import type { SessionConfig } from "./config.ts";
import { SessionFailure } from "./errors.ts";
import { upstreamJson, type Fetcher } from "./transport.ts";
import { isSettingsResult, type NamePatch, type SettingsTarget, type ProfileResult, type WorkspaceResult } from "./settings-model.ts";
import type { components } from "../../lib/api/generated.ts";

export type TeamOperation =
  | { kind: "roster"; query: string }
  | { kind: "create"; body: components["schemas"]["AppAccountCreate"] }
  | { kind: "reconcile"; body: components["schemas"]["AppAccountReconcile"] }
  | { kind: "role"; memberId: string; body: Pick<components["schemas"]["AppMember"], "role" | "revision"> };

export async function teamOperation(config: SessionConfig, accessToken: string, operation: TeamOperation,
  signal: AbortSignal, transport: Fetcher = fetch) {
  const base = `${config.apiOrigin}/v1/app/team`;
  const path = operation.kind === "roster" ? `${base}${operation.query}`
    : operation.kind === "create" ? `${base}/accounts`
    : operation.kind === "reconcile" ? `${base}/accounts/reconcile` : `${base}/${operation.memberId}`;
  const result = await upstreamJson(path, {
    method: operation.kind === "roster" ? "GET" : operation.kind === "role" ? "PATCH" : "POST",
    headers: { accept: "application/json", authorization: `Bearer ${config.technicalKey}`,
      "x-app-access-token": accessToken, ...(operation.kind === "roster" ? {} : { "content-type": "application/json" }) },
    ...(operation.kind === "roster" ? {} : { body: JSON.stringify(operation.body) }),
  }, signal, 6500, transport);
  if (result.status === 200) {
    if (operation.kind === "roster" && isAppMemberPage(result.body)) return result.body;
    if ((operation.kind === "create" || operation.kind === "reconcile") && isAppAccountResult(result.body)
      && result.body.idempotencyKey === operation.body.idempotencyKey) return result.body;
    if (operation.kind === "role" && result.body && typeof result.body === "object"
      && Object.keys(result.body).length === 1 && "member" in result.body && isAppMember(result.body.member)
      && result.body.member.userId === operation.memberId) return { member: result.body.member };
  }
  if (isAppError(result.body, result.status)) throw new SessionFailure(result.status, result.body.code, result.body.requestId);
  throw new SessionFailure(503, "upstream_unavailable");
}

export async function currentAppMe(config: SessionConfig, accessToken: string, signal: AbortSignal, transport: Fetcher = fetch): Promise<AppMe> {
  const result = await upstreamJson(`${config.apiOrigin}/v1/app/me`, {
    method: "GET", headers: { accept: "application/json", authorization: `Bearer ${config.technicalKey}`, "x-app-access-token": accessToken },
  }, signal, 6500, transport);
  if (result.status === 200 && isAppMe(result.body)) return result.body;
  if (isAppError(result.body, result.status)) {
    throw new SessionFailure(result.status, result.body.code, result.body.requestId, result.body.retryAfterSeconds);
  }
  throw new SessionFailure(503, "upstream_unavailable");
}

export async function appSettings(config: SessionConfig, accessToken: string, target: SettingsTarget, signal: AbortSignal, input?: NamePatch, transport: Fetcher = fetch): Promise<ProfileResult | WorkspaceResult> {
  const result = await upstreamJson(`${config.apiOrigin}/v1/app/${target === "profile" ? "me" : "workspace"}`, {
    method: input ? "PATCH" : "GET",
    headers: { accept: "application/json", authorization: `Bearer ${config.technicalKey}`, "x-app-access-token": accessToken,
      ...(input ? { "content-type": "application/json" } : {}) },
    ...(input ? { body: JSON.stringify(input) } : {}),
  }, signal, 6500, transport);
  if (result.status === 200 && isSettingsResult(result.body, target)) return result.body;
  if (isAppError(result.body, result.status)) throw new SessionFailure(result.status, result.body.code, result.body.requestId, result.body.retryAfterSeconds);
  throw new SessionFailure(503, "upstream_unavailable");
}
