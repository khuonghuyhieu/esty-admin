import type { Metadata } from "next";
import { HistoryScreen } from "@/features/fulfillment/history-screen";
import { guardApplication } from "@/features/app-session/server";
import { ProtectedRoute } from "@/features/app-session/protected-route";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const metadata: Metadata = { title: { absolute: "SketchPad — Export history" }, robots: { index: false, follow: false } };

export default async function FulfillmentPage() {
  const initial = await guardApplication("/fulfillment");
  return <ProtectedRoute admission={initial}>{initial.phase === "ready" ? <HistoryScreen /> : null}</ProtectedRoute>;
}
