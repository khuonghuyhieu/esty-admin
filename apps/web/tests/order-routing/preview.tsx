"use client";

import { useState } from "react";
import { adminClass, adminSurface, Button } from "@/components/ui";
import { OrderRoutingPanel } from "@/features/fulfillment/order-routing-panel";
import { directory, items } from "./sample";
import { client, versions } from "./transport";

export default function Preview() {
  const [file, setFile] = useState(false);
  return <main {...adminSurface} className={adminClass} style={{ padding: "var(--ui-page)", fontFamily: "system-ui, sans-serif" }}>
    <header style={{ display: "flex", justifyContent: "space-between", marginBottom: "var(--ui-gap)" }}>
      <h1 style={{ font: "bold var(--ui-title) system-ui" }}>Orders</h1>
      <Button type="button" onClick={() => setFile(!file)}>{file ? "Use API" : "Import file"}</Button>
    </header>
    <OrderRoutingPanel generation="fixture" runId="sample" shopId="71" connectionRevision={4} client={client} versions={versions} directory={directory}
      {...(file ? { source: "file" } as const : { source: "api", items } as const)} />
  </main>;
}
