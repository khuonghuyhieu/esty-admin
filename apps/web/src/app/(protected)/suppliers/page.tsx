import type { Metadata } from "next";
import { SuppliersScreen } from "@/features/fulfillment/suppliers-screen";
import { guardApplication } from "@/features/app-session/server";
import { ProtectedRoute } from "@/features/app-session/protected-route";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const metadata: Metadata = { title: { absolute: "SketchPad — Suppliers" }, robots: { index: false, follow: false } };

export default async function SuppliersPage() {
  const initial = await guardApplication("/suppliers");
  return <ProtectedRoute admission={initial}>{initial.phase === "ready" ? <SuppliersScreen /> : null}</ProtectedRoute>;
}
