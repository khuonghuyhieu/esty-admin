import { handleFulfillmentRequest } from "../../../../../features/fulfillment/handlers";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function fulfillment(request: Request) {
  return handleFulfillmentRequest(request);
}
export { fulfillment as GET, fulfillment as POST, fulfillment as PUT, fulfillment as PATCH,
  fulfillment as DELETE, fulfillment as HEAD, fulfillment as OPTIONS };
