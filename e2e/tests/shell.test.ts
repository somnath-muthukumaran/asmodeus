import { compare } from "../compare.ts";
import { expect, test } from "../fixtures.ts";

test("another app keeps the page, and usage shows only what tools said", async ({
  as,
}) => {
  const { page } = await as("niklaus");
  await page.getByRole("link", { name: /^Inbox/ }).press("Enter");
  await page.getByRole("button", { name: /Switch app/ }).press("Enter");
  await page
    .getByRole("menuitemradio", { name: /Payments Platform/ })
    .press("Enter");
  await expect(page.getByText("Only Payments Platform.")).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Inbox");

  await page.getByRole("button", { name: /^Usage/ }).press("Enter");
  const usage = page.getByRole("dialog", { name: "Usage" });
  const claude = usage.getByRole("region", { name: "Claude Code" });
  await expect(claude.getByText("Weekly")).toBeVisible();
  // It is not signed in, so there is nothing to show of it.
  const other = usage.getByRole("region", { name: "OpenCode" });
  await expect(other.getByText(/Not signed in/)).toBeVisible();
  await expect(other.getByRole("meter")).toHaveCount(0);
  await expect(usage.getByText(/This month in Payments/)).toBeVisible();
});

test("the menu looks as it should with one person", async ({ alone }) => {
  const { page } = await alone();
  await page.getByRole("link", { name: /^Inbox/ }).press("Enter");
  const list = page.getByRole("group", { name: "Inbox" });
  await compare(page, "alone-inbox", list);
  await expect(page.getByRole("button", { name: "Team" })).toHaveCount(0);
});
