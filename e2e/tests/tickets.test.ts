import type { Ticket } from "@asmodeus/contracts";
import { compare } from "../compare.ts";
import { expect, test } from "../fixtures.ts";

test("the tickets are the same as a list and as a board", async ({ as }) => {
  const { page } = await as("kavya");
  await page.getByRole("link", { name: "Tickets" }).press("Enter");
  const row = page.getByRole("button", { name: "Partial refunds" });
  await compare(page, "tickets-list", row);
  const count = page.getByText(/\d+ tickets · \d+ needs? you/);
  const words = await count.first().textContent();

  await page.getByRole("radio", { name: "Board" }).press("Space");
  const board = page.getByRole("group", { name: "Tickets", exact: true });
  await compare(page, "tickets-board", board.getByText("Partial refunds"));
  await expect(count.first()).toHaveText(words ?? "");
  await expect(board.getByRole("article")).toHaveCount(
    Number(words?.match(/(\d+) tickets/)?.[1]),
  );

  // The layout is in the address, so that Back brings it back.
  await board.getByRole("button", { name: "Partial refunds" }).press("Enter");
  await expect(
    page.getByRole("heading", { level: 1, name: "PAY-131" }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: /Tickets$/ })
    .first()
    .press("Enter");
  await expect(board).toBeVisible();
});

test("500 tickets scroll without a long stop", async ({ as }) => {
  const { page } = await as("kavya");
  await page.route(/\/tickets(\?.*)?$/, async (route) => {
    if (route.request().resourceType() === "document") return route.fallback();
    const response = await route.fetch();
    const some = (await response.json()) as Ticket[];
    const many = Array.from({ length: 500 }, (_, n) => ({
      ...(some[n % some.length] as Ticket),
      id: `many-${n}`,
      number: `PAY-${1000 + n}`,
    }));
    await route.fulfill({ response, json: many });
  });
  await page.getByRole("link", { name: "Tickets" }).press("Enter");
  for (const layout of ["List", "Board"]) {
    await page.getByRole("radio", { name: layout }).press("Space");
    await expect(page.getByText(/500 tickets/).first()).toBeVisible();
    const longest = await page.evaluate(async () => {
      const all = [...document.querySelectorAll<HTMLElement>("main, main *")];
      const box = all.find(
        (e) =>
          e.scrollHeight > e.clientHeight + 500 &&
          /auto|scroll/.test(getComputedStyle(e).overflowY),
      );
      if (!box) throw new Error("Nothing scrolls.");
      const frame = () => new Promise<number>(requestAnimationFrame);
      let before = await frame();
      let longest = 0;
      for (let n = 0; n < 90; n++) {
        box.scrollTop += 120;
        const now = await frame();
        longest = Math.max(longest, now - before);
        before = now;
      }
      return Math.round(longest);
    });
    console.log(`${layout}: the longest frame took ${longest} ms.`);
    // Far more than on any computer in use, so that a busy one does not fail.
    expect(longest).toBeLessThan(400);
  }
});
