import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const web = fileURLToPath(new URL("../../", import.meta.url));
const root = mkdtempSync(join(web, ".routing-preview-"));
process.on("exit", () => rmSync(root, { recursive: true, force: true }));
mkdirSync(join(root, "app"));
const policy = join(root, "app/api/app/fulfillment/product-types/policy");
mkdirSync(policy, { recursive: true });
writeFileSync(join(policy, "route.js"), `export function GET() {
  return Response.json({ configured: false, items: [], revision: 0, nextCursor: null });
}`);
writeFileSync(join(root, "app/layout.jsx"), `import '../../src/app/globals.css';
export default function Layout({ children }) { return <html lang="en"><body>{children}</body></html>; }`);
writeFileSync(join(root, "app/page.jsx"), `export { default } from '../../tests/order-routing/preview';`);
writeFileSync(join(root, "jsconfig.json"), JSON.stringify({ compilerOptions: { paths: { "@/*": ["../src/*"] } } }));
// The disposable preview must not contact the package registry for upgrade checks.
writeFileSync(join(root, "next.config.mjs"), "export default { devIndicators: false, experimental: { externalDir: true, agentUpgrade: false } };");
const server = spawn(process.execPath, [require.resolve("next/dist/bin/next"), "dev", "--webpack", "--hostname", "127.0.0.1", "--port", "34910"], {
  cwd: root, stdio: "inherit", env: { ...process.env, NEXT_TELEMETRY_DISABLED: "1" },
});
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => server.kill(signal));
server.on("exit", code => { process.exitCode = code ?? 1; });
