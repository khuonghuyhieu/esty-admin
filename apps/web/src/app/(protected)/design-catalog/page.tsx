import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ProtectedRoute } from "@/features/app-session/protected-route";
import { guardApplication } from "@/features/app-session/server";
import { DesignCatalogScreen } from "@/features/fulfillment/design-catalog-screen";
import { fulfillmentEnabled } from "@/features/fulfillment/navigation";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const metadata: Metadata = { title: { absolute: "SketchPad — Design Catalog" }, robots: { index: false, follow: false } };

export default async function DesignCatalogPage() {
  if (!fulfillmentEnabled("/design-catalog")) notFound();
  const initial = await guardApplication("/design-catalog");
  return <ProtectedRoute admission={initial}>{initial.phase === "ready" ? <DesignCatalogScreen /> : null}</ProtectedRoute>;
}
