import { expect, test } from "@playwright/test";

function contrastRatio(first: string, second: string) {
  const luminance = (color: string) => {
    const channels = color.match(/[\d.]+/g)!.slice(0, 3).map(Number).map(value => {
      const channel = value / 255;
      return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    });
    return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
  };
  const values = [luminance(first), luminance(second)].sort((a, b) => b - a);
  return (values[0] + 0.05) / (values[1] + 0.05);
}

for (const route of ["/", "/privacy"]) {
  test(`direct ${route} access has honest content, metadata and no overflow`, async ({ page }) => {
    const response = await page.goto(route);
    expect(response?.status()).toBe(200);
    expect(response!.headers()["content-security-policy"]).toBeUndefined();
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page).toHaveTitle(route === "/" ? "Internal own-shop workflow | Fulfillment Workspace" : "Privacy overview | Fulfillment Workspace");
    await expect(page.locator('meta[name="description"]')).toHaveAttribute("content", /internal.*own.*shop/i);
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
    await expect(page.locator('link[rel="canonical"]')).toHaveCount(0);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.locator('form, input, a[href^="mailto:"]')).toHaveCount(0);
    await expect(page.getByRole("main")).toContainText("own Etsy shop");
    await expect(page.getByRole("main")).toContainText("not offered to external sellers");
    await page.evaluate(() => document.fonts.ready);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    if (route === "/privacy") {
      await expect(page.locator(".draft-banner")).toBeVisible();
      await expect(page.getByRole("main")).toContainText("not submission-ready");
      await expect(page.getByRole("main")).toContainText("no login, forms, analytics or advertising trackers");
      await expect(page.getByRole("main")).toContainText("support email have not been confirmed");
      await expect(page.getByRole("main")).toContainText("hosting provider may process technical request information");
    } else {
      await expect(page.locator(".draft-banner")).toHaveCount(0);
      await expect(page.getByText("Draft website. Working title; publication details are not yet confirmed.", { exact: true })).toHaveCount(0);
      await expect(page.getByText("In development · Integrations not active", { exact: true })).toHaveCount(0);
      await expect(page.getByRole("main")).toContainText("BurgerPrints is the only supplier");
      await expect(page.getByRole("main")).toContainText("not live order data");
    }
  });

  test(`${route} skip link and every link are keyboard reachable with visible focus`, async ({ page }) => {
    await page.goto(route);
    await page.keyboard.press("Tab");
    const skip = page.getByRole("link", { name: "Skip to content" });
    await expect(skip).toBeFocused();
    await expect(skip).toBeInViewport();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("main")).toBeFocused();
    await page.goto(route);
    const links = page.getByRole("link");
    for (let i = 0; i < await links.count(); i++) {
      await page.keyboard.press("Tab");
      await expect(links.nth(i)).toBeFocused();
      await expect(links.nth(i)).toBeInViewport();
      const focus = await links.nth(i).evaluate(element => {
        const style = getComputedStyle(element);
        let ancestor = element.parentElement;
        while (ancestor && getComputedStyle(ancestor).backgroundColor === "rgba(0, 0, 0, 0)") {
          ancestor = ancestor.parentElement;
        }
        return {
          width: parseFloat(style.outlineWidth),
          style: style.outlineStyle,
          color: style.outlineColor,
          background: getComputedStyle(ancestor ?? document.documentElement).backgroundColor,
        };
      });
      expect(focus.width).toBeGreaterThanOrEqual(3);
      expect(focus.style).toBe("solid");
      expect(contrastRatio(focus.color, focus.background)).toBeGreaterThanOrEqual(3);
    }
  });

  test(`${route} every navigation link and CTA reaches its real destination`, async ({ page }) => {
    await page.goto(route);
    const links = await page.getByRole("link").evaluateAll(elements => elements.map(element => ({
      name: element.textContent,
      href: (element as HTMLAnchorElement).href,
    })));
    for (const [index, link] of links.entries()) {
      await page.goto(route);
      if (index === 0) await page.getByRole("link").nth(index).focus();
      await page.getByRole("link").nth(index).click();
      await expect(page, link.name ?? link.href).toHaveURL(link.href);
      const destination = new URL(link.href);
      if (destination.hash) {
        await expect(page.locator(destination.hash)).toBeInViewport();
      } else {
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      }
    }
  });

  test(`${route} reflows at 200% text size and honors reduced motion`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(route);
    await page.evaluate(() => document.fonts.ready);
    await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(await page.evaluate(() => matchMedia("(prefers-reduced-motion: reduce)").matches)).toBe(true);
    const moving = await page.locator("body *").evaluateAll(elements => elements.filter(element => {
      const style = getComputedStyle(element);
      return style.animationName !== "none" || style.transitionDuration.split(",").some(duration => parseFloat(duration) > 0);
    }).length);
    expect(moving).toBe(0);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    for (const link of await page.getByRole("link").all()) {
      if (await link.textContent() === "Skip to content") continue;
      await link.focus();
      await expect(link).toBeInViewport();
      const bounds = await link.boundingBox();
      expect(bounds!.x).toBeGreaterThanOrEqual(0);
      expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(page.viewportSize()!.width);
    }
  });
}

test("home to privacy to home is a working visitor journey", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Explore the workflow" }).click();
  await expect(page).toHaveURL(/#workflow$/);
  await expect(page.getByRole("heading", { name: "The planned path" })).toBeInViewport();
  await page.getByRole("link", { name: "Read the privacy overview" }).click();
  await expect(page).toHaveURL(/\/privacy$/);
  await page.getByRole("link", { name: "Return to home" }).click();
  await expect(page).toHaveURL("/");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Before fulfillment");
});

test("legacy privacy links permanently redirect, preserving query strings", async ({ page, request }) => {
  const redirect = await request.get("/privacy.html?source=legacy", { maxRedirects: 0 });
  expect(redirect.status()).toBe(308);
  expect(redirect.headers().location).toBe("/privacy?source=legacy");
  await page.goto("/privacy.html");
  await expect(page).toHaveURL(/\/privacy$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Privacy overview");
});

test("unknown routes return 404 and offer a working route home", async ({ page }) => {
  for (const route of ["/missing-page", "/application/missing-page", "/settings/missing-page", "/settings/team/missing-page"]) {
    const response = await page.goto(route);
    expect(response?.status()).toBe(404);
    expect(response!.headers()["content-security-policy"]).toBeUndefined();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("This page is not here.");
    await expect(page.locator(".draft-banner")).toBeVisible();
    await page.getByRole("link", { name: "Return to home" }).click();
    await expect(page).toHaveURL("/");
  }
});
