import { expect, type Page } from "@playwright/test";

export function sheetControls(page: Page) {
  const routing = page.getByRole("region", { name: "Order routing", exact: true });
  const actions = routing.getByRole("group", { name: "Sheet actions" });
  const picker = routing.getByRole("combobox", { name: "Supplier sheet", exact: true });
  const assignments = routing.getByRole("region", { name: "Assignments", exact: true });
  const table = (name: string) => routing.getByRole("table", { name: `${name} sheet`, exact: true });
  async function active(name: string, readOnly = false) {
    const grid = table(name);
    await expect(grid).toBeVisible();
    await expect(routing.getByRole("table")).toHaveCount(1);
    await expect(routing.getByRole("region", { name: / sheet$/ })).toHaveCount(1);
    await expect(routing.getByRole("region", { name, exact: true })).toHaveCount(0);
    await expect(routing.getByRole("heading", { name: /^(?:[123] \/ 3|BurgerPrints|Art House|Studio)/ })).toHaveCount(0);
    await expect(actions).toHaveCount(1);
    await expect(routing.getByRole("button", { name: "Change assignments" })).toHaveCount(0);
    await expect(grid.getByRole("columnheader").first()).toHaveAccessibleName("Etsy item");
    await expect(grid.getByRole("rowheader").first()).toBeVisible();
    const primary = actions.getByRole("button", { name: readOnly ? "Save files" : /Review groups/ });
    await expect(primary).toBeVisible();
    await expect(actions.getByRole("button").last()).toHaveAccessibleName(readOnly ? "Save files" : /Review groups/);
    await expect.poll(async () => {
      const [top, sheet, cta] = await Promise.all([actions.boundingBox(), grid.boundingBox(), primary.boundingBox()]);
      return top !== null && sheet !== null && cta !== null && top.y + top.height <= sheet.y + 1
        && Math.abs(top.x + top.width - cta.x - cta.width) <= 1;
    }).toBe(true);
    if (readOnly) {
      await expect(grid.getByRole("textbox")).toHaveCount(0);
      await expect(grid.getByRole("columnheader", { name: "Actions" })).toHaveCount(0);
      await expect(grid.getByRole("button", { name: /^Remove / })).toHaveCount(0);
      await expect(actions.getByRole("checkbox")).toHaveCount(0);
      await expect(actions.getByRole("button", { name: "Save files" })).toBeEnabled();
    }
    return grid;
  }
  async function switchTo(name: string, format: string, readOnly = false) {
    await picker.selectOption({ label: `${name} · ${format}` });
    return active(name, readOnly);
  }
  return { routing, actions, picker, assignments, active, switchTo };
}
