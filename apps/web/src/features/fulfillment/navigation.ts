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
}
