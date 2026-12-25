import type { Page } from "playwright";
import { expect, it } from "vitest";
import { focused, open } from "./open.ts";

const press = async (
  page: Page,
  name: string,
  key: string | undefined,
  nth = 0,
) => {
  const button = page.getByRole("button", { name, exact: true }).nth(nth);
  if (key) await button.press(key);
  else await button.click();
};

for (const [how, key] of [
  ["mouse", undefined],
  ["keyboard", "Enter"],
] as const) {
  it(`keeps the view menu open and gives the focus back, ${how}`, async () => {
    const page = await open("page=frame");
    const trigger = page.getByRole("button", { name: /^View/ }).first();
    if (key) await trigger.press(key);
    else await trigger.click();
    await page.getByRole("menu").waitFor();
    const month = page.getByRole("menuitemradio", { name: "By month" });
    const weeds = page.getByRole("menuitemcheckbox", { name: "Weeds" });
    if (key) {
      await month.press(key);
      await weeds.press(key);
    } else {
      await month.click();
      await weeds.click();
    }
    expect(await month.getAttribute("aria-checked")).toBe("true");
    expect(await weeds.getAttribute("aria-checked")).toBe("false");
    await page.keyboard.press("Escape");
    await page.getByRole("menu").waitFor({ state: "detached" });
    await expect.poll(() => focused(page)).toBe("View· By month");
  });

  it(`closes only the top layer of the full window, ${how}`, async () => {
    const page = await open("page=frame&size=large");
    await press(page, "Plant a bed", key);
    const dialog = page.getByRole("dialog");
    await dialog.waitFor();
    for (let step = 0; step < 6; step++) {
      await page.keyboard.press("Tab");
      expect(
        await dialog.evaluate((el) => el.contains(document.activeElement)),
      ).toBe(true);
    }
    await press(page, "Continue", key);
    await dialog.getByRole("heading", { name: "Water" }).waitFor();
    expect(
      await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth),
    ).toBe(true);
    await press(page, "Bed options", key);
    await page.getByRole("menu").waitFor();
    await page.keyboard.press("Escape");
    await page.getByRole("menu").waitFor({ state: "detached" });
    expect(await dialog.count()).toBe(1);
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "detached" });
    await expect.poll(() => focused(page)).toBe("Plant a bed");
  });
}

for (const theme of ["light", "dark"]) {
  it(`fits the smallest window, ${theme}`, async () => {
    const page = await open(`page=frame&size=large&theme=${theme}`);
    const wide = await page.evaluate(() =>
      [...document.querySelectorAll("section, section > *")]
        .filter(
          (el) =>
            el.clientWidth > 1 &&
            el.scrollWidth > el.clientWidth + 1 &&
            getComputedStyle(el).overflowX === "visible",
        )
        .map((el) => `${el.tagName} ${el.textContent?.slice(0, 40)}`),
    );
    expect(wide).toEqual([]);
    expect(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth,
      ),
    ).toBeLessThanOrEqual(0);
  });
}
