import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: ".", testMatch: "setup.spec.ts", workers: 1, timeout: 60000,
  use: { baseURL: "http://127.0.0.1:34920" },
  webServer: { command: "node server.mjs", url: "http://127.0.0.1:34920", gracefulShutdown: { signal: "SIGTERM", timeout: 5000 } },
});
