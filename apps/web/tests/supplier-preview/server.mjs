import { spawn } from "node:child_process";
import { cp, mkdtemp, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const web = fileURLToPath(new URL("../../", import.meta.url));
const root = await mkdtemp(resolve(web, ".supplier-preview-"));
try {
  await cp(resolve(web, "tests/supplier-preview/app"), resolve(root, "app"), { recursive: true });
  await writeFile(resolve(root, "tsconfig.json"), JSON.stringify({ compilerOptions: { paths: { "@/*": ["../src/*"] } } }));
  await writeFile(resolve(root, "next.config.mjs"), "export default { devIndicators: false }");
  const server = spawn(process.execPath, [resolve(web, "../../node_modules/next/dist/bin/next"), "dev", "--webpack", "--hostname", "127.0.0.1", "--port", "34920"], { cwd: root, stdio: "inherit", env: { PATH: process.env.PATH, CI: "1", NEXT_TELEMETRY_DISABLED: "1" } });
  process.on("SIGTERM", () => server.kill());
  process.on("SIGINT", () => server.kill());
  await new Promise(resolve => server.once("exit", resolve));
} finally {
  await rm(root, { recursive: true, force: true });
}
