import { fulfillmentEnabled, type FulfillmentPagePath } from "../fulfillment/navigation.ts";

const returnPaths = [
  "/application", "/settings", "/settings/team", "/connections/etsy", "/test-endpoint-etsy",
  "/fulfillment", "/fulfillment/new", "/fulfillment/settings", "/suppliers", "/suppliers/bp",
] as const;
export type ReturnPath = typeof returnPaths[number] | FulfillmentPagePath;

export function isReturnPath(value: unknown): value is ReturnPath {
  return typeof value === "string" && (returnPaths.some(path => path === value) || fulfillmentEnabled(value));
}

export function safeReturnPath(value: unknown): ReturnPath {
  return isReturnPath(value) ? value : "/application";
}
