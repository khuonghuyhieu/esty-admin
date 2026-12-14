"use client";

import { SupplierSetup } from "@/features/fulfillment/supplier-setup-screen";
import { setupAdapter, type SetupClient } from "@/features/fulfillment/supplier-setup-adapter";

// Only the disposable loopback app mounts this transport. No session or production fallback.
async function request(path: string, method = "GET", body?: unknown) {
  if (process.env.NODE_ENV !== "development" || location.origin !== "http://127.0.0.1:34920") throw new Error("Preview only");
  const response = await fetch(`/api/app/fulfillment/${path}`, {
    method, cache: "no-store", credentials: "omit", redirect: "error",
    headers: body ? { "content-type": "application/json" } : {}, body: JSON.stringify(body),
  });
  if (response.status !== 200) throw await response.json();
  return response;
}
const client: SetupClient = {
  async directory(shopId, cursor, limit, view) {
    const query = new URLSearchParams({ shopId, limit: String(limit) });
    if (view) query.set("view", view);
    if (cursor) query.set("cursor", cursor);
    return (await request(`directory?${query}`)).json();
  },
  async version(id) { return (await request(`versions/${id}`)).json(); },
  async putSupplier(id, body) { return (await request(`directory/${id}`, "PUT", body)).json(); },
  async putAssignment(id, shop, body) { return (await request(`directory/${id}/shops/${shop}`, "PUT", body)).json(); },
  async putTemplate(id, template, body) { return (await request(`directory/${id}/templates/${template}`, "PUT", body)).json(); },
  async saveDraft(id, body) { return (await request(`templates/${id}/draft`, "PUT", body)).json(); },
  async testDraft(id, body) {
    const response = await request(`template-drafts/${id}/test`, "POST", body);
    const filename = /^attachment; filename="(sample\.(?:csv|xlsx))"$/.exec(response.headers.get("content-disposition") ?? "")?.[1] ?? "";
    const blob = await response.blob();
    const digest = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
    const sha256 = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
    return { blob, filename, sha256, receipt: response.headers.get("x-test-receipt") ?? "" };
  },
  async publishDraft(id, body) { return (await request(`template-drafts/${id}/publish`, "POST", body)).json(); },
};
const port = setupAdapter(client);
export default function Preview() {
  return process.env.NODE_ENV === "development" ? <><p>Test workspace · synthetic data only</p><SupplierSetup port={port} shop="71" /></> : null;
}
