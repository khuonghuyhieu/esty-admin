import type { Metadata } from "next";
import { DraftScreen } from "@/features/fulfillment/draft-screen";
import { guardApplication } from "@/features/app-session/server";
import { ProtectedRoute } from "@/features/app-session/protected-route";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const metadata: Metadata = { title: { absolute: "SketchPad — Create export" }, robots: { index: false, follow: false } };

export default async function FulfillmentPage() {
  const initial = await guardApplication("/fulfillment/new");
  return <ProtectedRoute admission={initial}>{initial.phase === "ready" ? <DraftScreen /> : null}</ProtectedRoute>;
}
