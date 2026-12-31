import type { Page } from "playwright/test";
import { expect, test } from "../fixtures.ts";

/** Opens the pages of the one app that these tests use. */
async function knowledge(page: Page) {
  await page.goto(`${new URL(page.url()).origin}/knowledge`);
  await page
    .getByRole("button", { name: "App: choose" })
    .first()
    .press("Enter");
  await page
    .getByRole("button", { name: "Payments Platform", exact: true })
    .press("Enter");
  await expect(page.getByRole("tree")).toBeVisible();
}
const gap = (page: Page, name: string) => page.getByRole("listitem", { name });
const entry = (page: Page, name: RegExp) =>
  page.getByRole("treeitem", { name });

test("a page is searched, read and commented, and its owner hears of it", async ({
  as,
}) => {
  const { page, other } = await as("rahul");
  await knowledge(page);
  await page.getByRole("searchbox").fill("on-call");
  await entry(page, /^Refund failures/).press("Enter");
  await expect(
    page.getByRole("heading", { level: 1, name: "Refund failures" }),
  ).toBeVisible();
  await expect(page.getByText(/Agents are told that it may be/)).toBeVisible();
  await page
    .getByRole("textbox", { name: "Comment" })
    .fill("Who is on call at night?");
  await page.getByRole("button", { name: "Comment" }).press("Enter");
  await expect(page.getByText("Who is on call at night?")).toBeVisible();

  const { page: sana } = await other("sana");
  await sana.goto(`${new URL(page.url()).origin}/inbox?view=mine`);
  await sana
    .getByRole("button", { name: /^Comment on your page/ })
    .press("Enter");
  await sana.getByRole("button", { name: "Open the page" }).press("Enter");
  await expect(sana.getByText("Who is on call at night?")).toBeVisible();
});

test("a gap is dismissed, brought back and given to somebody", async ({
  as,
}) => {
  const { page, other } = await as("kavya");
  await knowledge(page);
  const reasons = gap(page, "Refund reasons and their codes");
  await expect(
    reasons.getByText("4 searches by the Builder and the Tester"),
  ).toBeVisible();
  await reasons.getByRole("button", { name: "Dismiss" }).press("Enter");
  await expect(reasons).toBeHidden();
  await page.getByRole("button", { name: "Undo" }).press("Enter");
  await reasons.getByRole("button", { name: "Assign" }).press("Enter");
  await page.getByRole("button", { name: "Sana", exact: true }).press("Enter");
  await expect(reasons.getByText(/Sana writes it/)).toBeVisible();

  // Only who is asked may let an agent write it, without the right to edit.
  const { page: sana } = await other("sana");
  await knowledge(sana);
  await expect(
    gap(sana, "How the support console shows refunds").getByRole("button"),
  ).toHaveCount(0);
  await gap(sana, "Refund reasons and their codes")
    .getByRole("button", { name: "Draft it with an agent" })
    .press("Enter");
  await expect(reasons.getByRole("button", { name: /Drafting/ })).toBeVisible();
});

test("a draft is accepted, and folders are made and moved", async ({ as }) => {
  const { page } = await as("kavya");
  await knowledge(page);
  await page
    .getByRole("region", { name: "Needs your review" })
    .getByRole("button", { name: "How a payout is calculated" })
    .press("Enter");
  await page.getByRole("button", { name: "Accept it" }).press("Enter");
  await expect(page.getByText("Current", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "New folder" }).press("Enter");
  const dialog = page.getByRole("dialog", { name: "New folder" });
  await dialog.getByRole("textbox", { name: "Name" }).fill("Money");
  await expect(
    dialog.getByRole("button", { name: "In Architecture" }),
  ).toBeVisible();
  await dialog.getByRole("button", { name: "Make the folder" }).press("Enter");
  await expect(
    page.getByRole("heading", { level: 1, name: "Money" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Rename or move" }).press("Enter");
  await page.getByRole("button", { name: "In Architecture" }).press("Enter");
  await page
    .getByRole("button", { name: "Product", exact: true })
    .press("Enter");
  await page.getByRole("button", { name: "Save" }).press("Enter");
  await expect(page.getByRole("navigation", { name: "Path" })).toHaveText(
    /Product.*Money/,
  );
});
