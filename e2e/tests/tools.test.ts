import { expect, test } from "../fixtures.ts";

test("the rules of an app are changed and restored", async ({ as }) => {
  const { page } = await as("niklaus");
  const origin = new URL(page.url()).origin;
  await page.goto(`${origin}/settings/tools`);
  await page
    .getByRole("button", { name: "App: choose" })
    .first()
    .press("Enter");
  await page
    .getByRole("button", { name: "Payments Platform", exact: true })
    .press("Enter");
  await page.getByRole("radio", { name: /^Any website/ }).press("Space");
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Let them ask" })
    .press("Enter");
  await expect(page.getByText(/^Careful: agents work only/)).toBeVisible();

  const never = page.getByRole("region", { name: "Never", exact: true });
  await never.getByRole("textbox").fill("terraform apply");
  await never.getByRole("textbox").press("Enter");
  await expect(never.getByText("terraform apply")).toBeVisible();

  await page
    .getByRole("button", { name: "Changes to these rules" })
    .press("Enter");
  await page
    .getByRole("button", { name: /You changed what agents can reach/ })
    .press("Enter");
  await page.getByRole("button", { name: "Restore" }).press("Enter");
  await expect(page.getByText("It is set like this again.")).toBeVisible();
  await page.goto(`${origin}/settings/tools`);
  await expect(page.getByText(/^Safe: agents work only/)).toBeVisible();
  await expect(never.getByText("terraform apply")).toBeVisible();
});
