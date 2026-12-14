import { defineConfig } from "@playwright/test";

const baseURL = "http://127.0.0.1:34910";
export default defineConfig({
  testDir: ".", testMatch: "routing.spec.ts", workers: 1,
  use: { baseURL },
  webServer: { command: "node serve.mjs", url: baseURL, gracefulShutdown: { signal: "SIGTERM", timeout: 5000 } },
});
