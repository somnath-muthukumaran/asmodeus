import { expect, test } from "../fixtures.ts";

test("the ideas are the same as a board and as a list", async ({ as }) => {
  const { page } = await as("priya");
  await page.getByRole("link", { name: "Ideas" }).press("Enter");
  const group = page.getByRole("group", { name: "Ideas", exact: true });
  await expect(group.getByRole("article").first()).toBeVisible();
  const numbers = async () =>
    [
      ...new Set((await group.textContent())?.match(/IDEA-\d+(?=\D)/g) ?? []),
    ].sort();
  const board = await numbers();
  expect(board.length).toBeGreaterThan(8);
  await page.getByRole("radio", { name: "List" }).press("Space");
  await expect(group.getByRole("article")).toHaveCount(0);
  expect(await numbers()).toEqual(board);
});

test("an idea is declined with a reason, and opened again", async ({ as }) => {
  const { page } = await as("priya");
  await page.getByRole("link", { name: "Ideas" }).press("Enter");
  const title = "Payout delay text messages";
  await page.getByRole("button", { name: `Decline ${title}` }).press("Enter");
  const dialog = page.getByRole("dialog");
  await expect(
    dialog.getByText("Sana sees your reason in Inbox."),
  ).toBeVisible();
  await dialog.getByRole("textbox").fill("The email is enough for now.");
  await dialog.getByRole("button", { name: "Decline" }).press("Enter");
  await expect(
    page.getByText(`Declined ${title}.`, { exact: true }),
  ).toBeVisible();

  await page.getByRole("button", { name: "Not going ahead" }).press("Enter");
  await expect(
    page.getByText("IDEA-18 · Declined: The email is enough for now."),
  ).toBeVisible();
  await page.getByRole("button", { name: `Reopen ${title}` }).press("Enter");
  await expect(
    page.getByRole("button", { name: `Decline ${title}` }),
  ).toBeVisible();

  // Wanted by one more, and by one less again.
  const want = page.getByRole("button", {
    name: new RegExp(`^Want this too.*${title}`),
  });
  await expect(want).toHaveAttribute("aria-pressed", "true");
  await want.press("Enter");
  await expect(want).toHaveText("0");
  await want.press("Enter");
  await expect(want).toHaveText("1");
});

test("a developer reads how many ideas are being prepared", async ({ as }) => {
  const { page } = await as("sana");
  await page.getByRole("link", { name: "Ideas" }).press("Enter");
  await expect(
    page.getByText(
      /^You see an idea when its tickets are ready\. \d+ more are being prepared\.$/,
    ),
  ).toBeVisible();
  await expect(page.getByText("Multi-currency wallets")).toHaveCount(0);
  await expect(page.getByText("Refunds overhaul")).toBeVisible();
});
