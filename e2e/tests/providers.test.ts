import { expect, test } from "../fixtures.ts";

test("a person is reminded to sign in, and a model is turned off", async ({
  as,
}) => {
  const { page, other } = await as("niklaus");
  await page.getByRole("button", { name: "Settings" }).press("Enter");
  await page
    .getByRole("link", { name: "Providers", exact: true })
    .press("Enter");
  await page.getByRole("button", { name: "Open Claude Code" }).press("Enter");
  const tab = async (name: string) => {
    await page.getByRole("tab", { name }).focus();
    await page.keyboard.press("Enter");
  };

  await tab("People");
  await page.getByRole("button", { name: "Remind Rahul" }).press("Enter");
  await expect(
    page.getByRole("button", { name: "Rahul was reminded" }),
  ).toBeDisabled();

  const rahul = await other("rahul");
  await rahul.page
    .getByRole("link", { name: /^Inbox/ })
    .first()
    .press("Enter");
  await expect(
    rahul.page.getByText(/asks you to sign in to Claude Code/).first(),
  ).toBeVisible();

  await tab("Models");
  await page.getByRole("switch", { name: "Opus 5.5" }).press("Space");
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText("Planner, Builder to Codex");
  await dialog
    .getByRole("button", { name: "Turn off Opus 5.5" })
    .press("Enter");
  await expect(
    page.getByRole("switch", { name: "Opus 5.5" }),
  ).not.toBeChecked();
  await page.reload();
  await expect(
    page.getByRole("switch", { name: "Opus 5.5" }),
  ).not.toBeChecked();
});
