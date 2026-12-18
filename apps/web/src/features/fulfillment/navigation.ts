export const fulfillmentPages = [
  { path: "/design-catalog", section: "designCatalog", label: "Design Catalog", icon: "pen" },
  { path: "/product-types", section: "productTypes", label: "Product Types", icon: "layers" },
] as const;
export type FulfillmentPagePath = typeof fulfillmentPages[number]["path"];
export type FulfillmentSection = "orders" | "suppliers" | typeof fulfillmentPages[number]["section"];

// Activate each entry only with its protected page and compatible Orders readers.
const enabledFulfillmentPages: readonly FulfillmentPagePath[] = ["/product-types","/design-catalog"];
export function fulfillmentEnabled(path: string): path is FulfillmentPagePath {
  return enabledFulfillmentPages.some(enabled => enabled === path);
}

export function fulfillmentSection(pathname: string) {
  switch (pathname) {
    case "/fulfillment":
    case "/fulfillment/new":
      return "orders";
    case "/suppliers":
    case "/suppliers/bp":
    case "/fulfillment/settings":
      return "suppliers";
  }
  if (fulfillmentEnabled(pathname)) return fulfillmentPages.find(page => page.path === pathname)?.section;
}
