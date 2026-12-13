import { expect, test } from "@playwright/test";

// The one registry of keys (docs/design/controls.md): the help screen lists them, and the
// keys the owner already used still do what they did.
test("? opens the help screen over the island, Esc closes it, M still opens the mods", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/?seed=7");
  await expect(page.getByTestId("stage")).toBeVisible();
  await page.waitForFunction(() => window.__help !== undefined);

  await page.keyboard.press("?");
  await expect(page.getByTestId("help")).toBeVisible();
  const opened = await page.evaluate(() => window.__help?.());
  expect(opened?.open).toBe(true);
  expect(opened?.lines ?? 0).toBeGreaterThan(10);

  // While it is open it takes every key: M does not open the mod menu under it.
  await page.keyboard.press("m");
  await expect(page.getByTestId("modmenu")).toBeHidden();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("help")).toBeHidden();

  // M and Esc as before: the mod menu opens and closes.
  await page.keyboard.press("m");
  await expect(page.getByTestId("modmenu")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("modmenu")).toBeHidden();
  expect(errors).toEqual([]);
});
