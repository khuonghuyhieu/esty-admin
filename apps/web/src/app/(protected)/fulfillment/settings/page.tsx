import type { Metadata } from "next";
import { ConfigurationScreen } from "@/features/fulfillment/configuration-screen";
import { guardApplication } from "@/features/app-session/server";
import { ProtectedRoute } from "@/features/app-session/protected-route";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const metadata: Metadata = { title: { absolute: "SketchPad — BurgerPrints settings" }, robots: { index: false, follow: false } };

export default async function FulfillmentPage() {
  const initial = await guardApplication("/fulfillment/settings");
  return <ProtectedRoute admission={initial}>{initial.phase === "ready" ? <ConfigurationScreen /> : null}</ProtectedRoute>;
}
