import { expect, test } from "../fixtures.ts";

test("an app is archived, stays readable and is restored", async ({ as }) => {
  const { page } = await as("niklaus");
  await page.getByRole("button", { name: "Settings" }).press("Enter");
  await page.getByRole("link", { name: "Apps", exact: true }).press("Enter");
  await page
    .getByRole("button", { name: "Open Payments Platform" })
    .press("Enter");
  await expect(
    page.getByRole("heading", { name: "Payments Platform", level: 1 }),
  ).toBeVisible();

  await page.getByRole("button", { name: "Edit" }).press("Enter");
  await page.getByRole("textbox", { name: "Name", exact: true }).fill("Pay");
  await page.getByRole("button", { name: "Save", exact: true }).press("Enter");
  await expect(
    page.getByRole("heading", { name: "Pay", level: 1 }),
  ).toBeVisible();

  await page.getByRole("button", { name: "Archive" }).press("Enter");
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Archive Pay" })
    .press("Enter");
  await expect(page.getByText(/^This app is archived\./)).toBeVisible();
  await expect(page.getByRole("button", { name: "Edit" })).toHaveCount(0);
  await page.reload();
  await page.getByRole("button", { name: "Restore" }).press("Enter");
  await expect(page.getByRole("button", { name: "Edit" })).toBeVisible();
});

test("a person asks for an app, and hears what became of it", async ({
  as,
}) => {
  const { page, other } = await as("sana");
  await page.goto(`${new URL(page.url()).origin}/new-app`);
  await page
    .getByRole("textbox", { name: "Which app do you need, and what for?" })
    .fill("Tax reports, for the finance team");
  await page.getByRole("button", { name: "Send the request" }).press("Enter");
  await expect(
    page.getByRole("heading", { name: "Your request is on its way" }),
  ).toBeVisible();

  const owner = await other("niklaus");
  await owner.page
    .getByRole("link", { name: /^Inbox/ })
    .first()
    .press("Enter");
  await owner.page
    .getByRole("button", { name: /Sana asks for a new app/ })
    .first()
    .press("Enter");
  await owner.page.getByRole("button", { name: "Decline" }).press("Enter");
  await owner.page.getByRole("textbox").last().fill("The books do that.");
  await owner.page
    .getByRole("group", { name: "Decline" })
    .getByRole("button", { name: "Decline" })
    .press("Enter");
  await expect(
    owner.page.getByRole("button", { name: "Undo" }).first(),
  ).toBeVisible();
});
