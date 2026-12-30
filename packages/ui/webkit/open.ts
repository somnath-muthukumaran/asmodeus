import { type Browser, type Page, webkit } from "playwright";
import { afterAll, afterEach, beforeAll, expect, inject } from "vitest";

let browser: Browser;
let page: Page | undefined;
const errors: string[] = [];

beforeAll(async () => {
  browser = await webkit.launch();
});
afterEach(async () => {
  await page?.close();
  page = undefined;
  expect(errors.splice(0)).toEqual([]);
});
afterAll(() => browser?.close());

/** Opens a page of the gallery, for example "page=lists&theme=dark". */
export async function open(query: string): Promise<Page> {
  page = await browser.newPage({ viewport: { width: 1200, height: 760 } });
  // What is not there fails soon, well before the test runs out of time.
  page.setDefaultTimeout(5000);
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(`${inject("gallery")}?${query}`);
  await page.getByRole("heading", { name: "Gallery" }).waitFor();
  return page;
}

/** The name of what has the focus. */
export const focused = (on: Page) =>
  on.evaluate(() => {
    const element = document.activeElement;
    return element?.getAttribute("aria-label") ?? element?.textContent ?? "";
  });
