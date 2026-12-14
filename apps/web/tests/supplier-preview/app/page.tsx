"use client";

import { SupplierSetup } from "@/features/fulfillment/supplier-setup-screen";
import type { SetupPort } from "@/features/fulfillment/supplier-setup";

declare global {
  interface Window {
    setupProbe: SetupPort;
    downloadProbe: (...args: Parameters<SetupPort["test"]>) => Promise<{ bytes: number[]; receipt: string }>;
  }
}
const port: SetupPort = {
  supplier: (...args) => window.setupProbe.supplier(...args),
  assign: (...args) => window.setupProbe.assign(...args),
  template: (...args) => window.setupProbe.template(...args),
  version: id => window.setupProbe.version(id),
  draft: (...args) => window.setupProbe.draft(...args),
  publish: (...args) => window.setupProbe.publish(...args),
  async test(...args) {
    const { bytes, receipt } = await window.downloadProbe(...args);
    return { file: new Blob([Uint8Array.from(bytes)]), receipt };
  },
};
export default function Preview() {
  return <><p>Test workspace · synthetic data only</p><SupplierSetup port={port} shops={["71"]} initial={[]} /></>;
}
