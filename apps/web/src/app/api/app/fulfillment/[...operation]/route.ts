import { randomUUID } from "node:crypto";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Initial FE release is deliberately non-operational. No provider, API or fixture
// transport is reachable here. The coordinator owns the later fixed BFF cutover.
function unavailable() {
  return Response.json({ code: "configuration_unavailable", requestId: randomUUID() }, {
    status: 503, headers: { "cache-control": "private, no-store", "x-content-type-options": "nosniff" },
  });
}
export { unavailable as GET, unavailable as POST, unavailable as PUT, unavailable as PATCH };
