import type { Locator } from "playwright";
import { expect, it } from "vitest";
import { open } from "./open.ts";

const ring = (on: Locator) =>
  on.evaluate((element: HTMLElement) => {
    element.focus();
    return {
      visible: element.matches(":focus-visible"),
      outline: getComputedStyle(element).outlineStyle,
    };
  });

it("draws no ring around a title that took the focus by itself", async () => {
  const page = await open("page=frame");
  await page.keyboard.press("Tab");
  const title = page.getByRole("heading", {
    level: 1,
    name: "Beds",
    exact: true,
  });
  expect(await ring(title)).toEqual({ visible: true, outline: "none" });
  const button = page.getByRole("button", { name: "New bed" });
  expect(await ring(button)).toEqual({ visible: true, outline: "solid" });
});
