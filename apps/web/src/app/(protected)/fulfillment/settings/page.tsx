import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { guardApplication } from "@/features/app-session/server";
import { ProtectedRoute } from "@/features/app-session/protected-route";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const metadata: Metadata = { title: { absolute: "SketchPad — Suppliers" }, robots: { index: false, follow: false } };

export default async function FulfillmentPage() {
  const initial = await guardApplication("/fulfillment/settings");
  if (initial.phase === "ready") redirect("/suppliers");
  return <ProtectedRoute admission={initial}>{null}</ProtectedRoute>;
}
