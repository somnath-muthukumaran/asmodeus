import type { Page } from "playwright";
import { expect, it } from "vitest";
import { focused, open } from "./open.ts";

/**
 * Presses a button and waits until the log begins with a line. Measured in the
 * page: from outside, waiting of its own would be counted.
 */
const timed = (page: Page, press: string, first: string) =>
  page.evaluate(
    async ([press, first]) => {
      const from = performance.now();
      [...document.querySelectorAll("button")]
        .find((one) => one.textContent === press)
        ?.click();
      const begins = () =>
        document
          .querySelector("[aria-label='Long log'] li[data-at='0']")
          ?.textContent?.endsWith(first as string);
      while (!begins() && performance.now() - from < 8000) {
        await new Promise((done) => setTimeout(done));
      }
      await new Promise((done) => requestAnimationFrame(done));
      return performance.now() - from;
    },
    [press, first],
  );

it("opens 20,000 lines within 2 seconds, and stays quick", async () => {
  const page = await open("page=work&lines=20000");
  const log = page.getByRole("region", { name: "Long log" });
  await log.getByText("Loaf 1", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Open or shut" }).click();
  await log.waitFor({ state: "detached" });
  const opened = await timed(page, "Open or shut", "Loaf 1");
  expect(opened).toBeLessThan(2000);
  // Only what can be seen is drawn.
  expect(await log.locator("li").count()).toBeLessThan(60);

  const scroll = async (part: number, seen: string) => {
    const from = Date.now();
    await log.evaluate((element, part) => {
      element.scrollTop = element.scrollHeight * part;
    }, part);
    await log.getByText(seen, { exact: true }).waitFor();
    return Date.now() - from;
  };
  const down = await scroll(1, "Loaf 20000");
  const up = await scroll(0, "Loaf 1");
  expect(Math.max(down, up)).toBeLessThan(500);
  const filtered = await timed(page, "Every tenth", "Loaf 10");
  expect(filtered).toBeLessThan(500);
  console.log(
    `20,000 lines: opened ${opened} ms, scrolled ${down} and ${up} ms, filtered ${filtered} ms`,
  );
});

it("follows the newest line until the person scrolls up", async () => {
  const page = await open("page=work&lines=2000");
  const log = page.getByRole("region", { name: "Long log" });
  const follow = page.getByRole("button", { name: "Follow" });
  await follow.click();
  await log.getByText("Loaf 2000", { exact: true }).waitFor();
  await log.hover();
  await page.mouse.wheel(0, -900);
  await expect.poll(() => follow.getAttribute("aria-pressed")).toBe("false");
  await page.mouse.wheel(0, 100_000);
  await expect.poll(() => follow.getAttribute("aria-pressed")).toBe("true");
});

it("keeps the focus on a line that scrolls out of view", async () => {
  const page = await open("page=work&lines=2000");
  const log = page.getByRole("region", { name: "Long log" });
  await log.locator("li[data-at='1']").focus();
  await log.evaluate((element) => {
    element.scrollTop = element.scrollHeight;
  });
  await log.getByText("Loaf 2000", { exact: true }).waitFor();
  expect(await focused(page)).toContain("Loaf 2");
});
