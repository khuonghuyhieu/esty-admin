import { randomUUID } from "node:crypto";
import type { Page } from "@playwright/test";
import { readSessionConfig } from "../../src/features/app-session/config.ts";
import { newContext, sealCookie } from "../../src/features/app-session/cookies.ts";

export function sessionEnv() {
  const key = process.env.SUPPLIER_TEST_KEY;
  if (!key) throw new Error("Missing isolated supplier test key");
  return {
    APP_SESSION_MODE: "local", APP_ORIGIN: "http://127.0.0.1:34920", SITE_MODE: "draft",
    APP_API_ORIGIN: "http://127.0.0.1:34921", APP_AUTH_URL: "http://127.0.0.1:34922",
    APP_SESSION_COOKIE_KEY: key, APP_API_TECHNICAL_KEY: "synthetic-only", APP_AUTH_API_KEY: "synthetic-only",
    NEXT_TELEMETRY_DISABLED: "1",
  };
}

export async function installSession(page: Page, member: boolean) {
  const config = readSessionConfig(sessionEnv()), auth = newContext();
  const cookie = { url: config.origin, httpOnly: true, sameSite: "Lax" as const };
  await page.context().addCookies([
    { ...cookie, name: config.names.context, value: sealCookie(config, "context", auth) },
    { ...cookie, name: config.names.session, value: sealCookie(config, "session", {
      generation: auth.generation, accessToken: randomUUID(), refreshToken: randomUUID(), expiresAt: Math.floor(Date.now() / 1000) + 3600,
    }) },
  ]);
  const profile = { userId: randomUUID(), displayName: "Synthetic User", revision: 1 };
  const me = {
    profile, email: "user@example.test", workspace: { id: randomUUID(), displayName: "Test workspace", revision: 1 },
    membership: { ...profile, role: member ? "member" : "owner", status: "active" }, capabilities: ["profile.read.self", "etsy.connection.read"],
  };
  await page.route("**/api/app/me", route => route.fulfill({ json: me }));
  return auth;
}
