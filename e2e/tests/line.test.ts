import { expect, test } from "../fixtures.ts";

test("the line at the top comes and goes with the network", async ({ as }) => {
  const { page } = await as("priya");
  const line = page.getByText("This computer is offline.");
  await expect(page.getByRole("heading", { name: /Priya/ })).toBeVisible();
  await page.context().setOffline(true);
  await expect(line).toBeVisible();
  // The pages stay open.
  // Playwright's own click hangs in WebKit without a network, on any page.
  await page.getByRole("link", { name: "Tickets" }).dispatchEvent("click");
  await expect(page.getByRole("heading", { name: "Tickets" })).toBeVisible();
  await page.context().setOffline(false);
  await expect(
    page.getByText("Connected again.", { exact: true }),
  ).toBeVisible();
  await expect(line).toBeHidden();
});
