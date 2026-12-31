import type { Ticket } from "@asmodeus/contracts";
import { expect, test } from "../fixtures.ts";

test("a ticket is found and opened with the keyboard alone", async ({ as }) => {
  const { page } = await as("kavya");
  await expect(page.getByRole("button", { name: /^Jump to/ })).toBeVisible();
  await page.keyboard.press("ControlOrMeta+k");
  const box = page.getByRole("dialog", { name: "Search or jump to" });
  await expect(box.getByRole("group", { name: "Needs you" })).toBeVisible();
  await page.keyboard.type("pay132");
  await expect(box.getByRole("option").first()).toContainText("Refund API v2");
  await page.keyboard.press("Enter");
  await expect(box).toHaveCount(0);
  await expect(
    page.getByRole("heading", { level: 1, name: "Refund API v2" }),
  ).toBeFocused();

  await page.getByRole("button", { name: /^Jump to/ }).press("Enter");
  await expect(box.getByRole("group", { name: "Recent" })).toContainText(
    "PAY-132",
  );
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: /^Jump to/ })).toBeFocused();
});

test("the first result of 10,000 shows at once", async ({ as }) => {
  const { page } = await as("kavya");
  await expect(page.getByRole("button", { name: /^Jump to/ })).toBeVisible();
  await page.route(/\/tickets$/, async (route) => {
    const back = await route.fetch();
    const [one] = (await back.json()) as Ticket[];
    await route.fulfill({
      json: Array.from({ length: 10_000 }, (_, n) => ({
        ...one,
        id: `many-${n}`,
        number: `PAY-${n + 1000}`,
        title: `Order number ${n} of the shop`,
      })),
    });
  });
  await page.keyboard.press("ControlOrMeta+k");
  const box = page.getByRole("dialog", { name: "Search or jump to" });
  await expect(box.getByRole("status")).toHaveText("Showing all apps");
  // From the key to the picture on the screen, for each letter.
  await page.evaluate(() => {
    const times: number[] = [];
    Object.assign(window, { times });
    addEventListener(
      "keydown",
      ({ timeStamp }) => {
        const look = () =>
          requestAnimationFrame(() => {
            const now = document.querySelector(
              '[role="dialog"] [role="status"]',
            )?.textContent;
            if (!now?.includes("result")) look();
            else setTimeout(() => times.push(performance.now() - timeStamp));
          });
        look();
      },
      true,
    );
  });
  for (const key of "order number 77") {
    await page.keyboard.press(key === " " ? "Space" : key);
    await page.waitForTimeout(60);
  }
  await expect(box.getByRole("option").first()).toContainText(
    "Order number 77",
  );
  const times = await page.evaluate(
    () => (window as unknown as { times: number[] }).times,
  );
  const slowest = Math.max(...times);
  console.log(`Jump to: the slowest letter took ${Math.round(slowest)} ms.`);
  expect(times).toHaveLength(15);
  expect(slowest).toBeLessThan(100);
});
