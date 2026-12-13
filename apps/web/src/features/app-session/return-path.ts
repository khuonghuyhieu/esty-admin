const returnPaths = [
  "/application", "/settings", "/settings/team", "/connections/etsy", "/test-endpoint-etsy",
  "/fulfillment", "/fulfillment/new", "/fulfillment/settings", "/suppliers", "/suppliers/bp",
] as const;
export type ReturnPath = typeof returnPaths[number];

export function isReturnPath(value: unknown): value is ReturnPath {
  return returnPaths.includes(value as ReturnPath);
}

export function safeReturnPath(value: unknown): ReturnPath {
  return isReturnPath(value) ? value : "/application";
}
