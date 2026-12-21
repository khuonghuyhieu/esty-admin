import { defineConfig } from "@playwright/test";
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { sessionEnv } from "./session";

process.env.SUPPLIER_TEST_KEY ??= randomBytes(32).toString("base64url");

export default defineConfig({
  testDir: ".", testMatch: ["setup.spec.ts", "product-types.spec.ts", "design-catalog.spec.ts", "design-extra-urls.spec.ts", "design-import.spec.ts"], workers: 1, timeout: 60000,
  use: { baseURL: "http://127.0.0.1:34920" },
  webServer: {
    cwd: fileURLToPath(new URL("../../", import.meta.url)),
    command: "node ../../node_modules/next/dist/bin/next start --hostname 127.0.0.1 --port 34920",
    url: "http://127.0.0.1:34920", env: sessionEnv(), gracefulShutdown: { signal: "SIGTERM", timeout: 5000 },
  },
});
