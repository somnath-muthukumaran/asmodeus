import { expect, test } from "../fixtures.ts";

test("an own strategy is made, changed and followed by an app", async ({
  as,
}) => {
  const { page } = await as("niklaus");
  await page.getByRole("button", { name: "Settings" }).press("Enter");
  await expect(
    page.getByRole("complementary", { name: "Preview of Production" }),
  ).toBeVisible();

  await page.getByRole("button", { name: "New strategy" }).press("Enter");
  await page.getByRole("menuitem", { name: /^MVP/ }).press("Enter");
  await page.getByRole("textbox", { name: "Name" }).fill("Team tools");
  await page.getByRole("textbox", { name: "Name" }).press("Enter");
  await expect(
    page.getByRole("heading", { level: 1, name: "Team tools" }),
  ).toBeVisible();

  await page
    .getByRole("radiogroup", { name: "Screen map and screens runs" })
    .getByRole("radio", { name: "Off" })
    .press("Space");
  const bar = page.getByRole("region", { name: "Unsaved changes" });
  await bar.getByRole("button", { name: "Save" }).press("Enter");
  await expect(bar).toBeHidden();
  await expect(
    page.getByText(/Look no longer waits for a person/),
  ).toBeVisible();

  await page.getByRole("tab", { name: "Apps" }).focus();
  await page.keyboard.press("Enter");
  await page
    .getByRole("button", { name: "Move Payments Platform here" })
    .press("Enter");
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("These checks stop for Payments Platform");
  await dialog
    .getByRole("button", { name: "Move Payments Platform" })
    .press("Enter");
  await expect(
    page.getByText("1 app follows it: Payments Platform.", { exact: false }),
  ).toBeVisible();
  // It is still so after a new start of the page.
  await page.reload();
  await expect(
    page.getByText("1 app follows it: Payments Platform.", { exact: false }),
  ).toBeVisible();
});
