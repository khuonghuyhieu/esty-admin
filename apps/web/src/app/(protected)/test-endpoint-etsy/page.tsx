import type { Metadata } from "next";
import { EtsyEndpointTestScreen } from "@/features/etsy-connection/etsy-endpoint-test-screen";
import { guardApplication } from "@/features/app-session/server";
import { ProtectedRoute } from "@/features/app-session/protected-route";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const metadata: Metadata = {
  title: "Test Etsy endpoints",
  robots: { index: false, follow: false },
};

export default async function EtsyEndpointTestPage() {
  const admission = await guardApplication("/test-endpoint-etsy");
  return <ProtectedRoute admission={admission}>{admission.phase === "ready" ? <EtsyEndpointTestScreen /> : null}</ProtectedRoute>;
}
