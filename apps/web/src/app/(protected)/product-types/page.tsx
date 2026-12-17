import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { guardApplication } from "@/features/app-session/server";
import { ProtectedRoute } from "@/features/app-session/protected-route";
import { fulfillmentEnabled } from "@/features/fulfillment/navigation";
import { ProductTypesScreen } from "@/features/fulfillment/product-types-screen";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const metadata: Metadata = { title: { absolute: "SketchPad — Product Types" }, robots: { index: false, follow: false } };

export default async function ProductTypesPage() {
  if (!fulfillmentEnabled("/product-types")) notFound();
  const initial = await guardApplication("/product-types");
  return <ProtectedRoute admission={initial}>{initial.phase === "ready" ? <ProductTypesScreen /> : null}</ProtectedRoute>;
}
