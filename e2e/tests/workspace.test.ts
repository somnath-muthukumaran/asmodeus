import { expect, test } from "../fixtures.ts";

test("a screen is discussed, and signed with the others", async ({ as }) => {
  const { page } = await as("ishaan");
  const press = (name: string) =>
    page.getByRole("button", { name, exact: true }).press("Enter");
  await page.getByRole("link", { name: "Designs" }).press("Enter");
  await page
    .getByRole("button", { name: /^Open Dispute overview\./ })
    .press("Enter");
  await expect(
    page
      .frameLocator("iframe[title='Picture of Dispute overview']")
      .getByRole("heading", { name: "Dispute of 480.00" }),
  ).toBeVisible();

  await press("Comment");
  await page
    .getByRole("button", { name: /^Place of the new/ })
    .press("ArrowUp");
  await page.getByRole("textbox", { name: "New comment" }).fill("Add a date");
  await press("Post");
  const mine = page.getByRole("article", { name: /^You,/ });
  await expect(mine).toContainText("Add a date");
  await expect(
    page.getByRole("button", { name: "Comment 3 by you" }),
  ).toBeVisible();
  await mine.getByRole("button", { name: "Resolve" }).press("Enter");
  await expect(mine).toHaveCount(0);

  await press("Decide");
  await press("Yes, like this");
  await page.keyboard.press("Escape");
  await expect(page.getByText("The answer is in.")).toBeVisible();
  // It counts after ten seconds.
  await expect(page.getByText(/^Signed by you\. It is locked/)).toBeVisible({
    timeout: 20_000,
  });
});
