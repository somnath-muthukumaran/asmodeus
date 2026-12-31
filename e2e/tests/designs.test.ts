import { expect, test } from "../fixtures.ts";

test("the board and the files lead to the design workspace", async ({ as }) => {
  const { page } = await as("ishaan");
  await page.getByRole("link", { name: "Designs" }).press("Enter");
  await expect(page.getByText("4 tickets and 3 ideas")).toBeVisible();
  await expect(page.getByText("Needs you: one yes").first()).toBeVisible();

  // The drawn page shows itself, and nothing in it runs or can be reached.
  const frame = page.locator("iframe").first();
  await expect(frame).toHaveAttribute("sandbox", "");
  await expect(
    page.frameLocator("iframe").first().locator("h1"),
  ).toBeAttached();
  const address = await frame.getAttribute("src");
  const rules = (await fetch(address ?? "")).headers.get(
    "content-security-policy",
  );
  expect(rules).toContain("sandbox; default-src 'none'");

  await page
    .getByRole("button", { name: "Start designing MER-24" })
    .press("Enter");
  await expect(page).toHaveURL(/\/designs\/workspace\?ticket=MER-24$/);
  await page.goBack();
  await page
    .getByRole("button", { name: /^Open Payouts list\./ })
    .press("Enter");
  await expect(page).toHaveURL(/workspace\?idea=IDEA-14&screen=S1$/);
  await page.goBack();

  await page.getByRole("radio", { name: "Files" }).press("Space");
  await expect(page.getByText("All apps · 10 screens")).toBeVisible();
  await page.getByRole("searchbox").fill("refund-form");
  await expect(page.getByText("1 of 10 screens")).toBeVisible();
  await page
    .getByRole("button", { name: "Open empty.html of Refund form" })
    .press("Enter");
  await expect(page).toHaveURL(/workspace\?file=[^&]+&state=empty$/);
});

test("who only looks cannot start designing", async ({ as }) => {
  const { page } = await as("sana");
  await page.getByRole("link", { name: "Designs" }).press("Enter");
  await expect(page.getByText("A designer has not started yet")).toBeVisible();
  await expect(
    page.getByRole("button", { name: /Start designing/ }),
  ).toHaveCount(0);
});
