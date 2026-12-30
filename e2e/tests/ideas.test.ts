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

test("an idea is written, kept, saved as a draft and deleted", async ({
  as,
}) => {
  const { page } = await as("priya");
  await page.getByRole("link", { name: "Ideas" }).press("Enter");
  await page.getByRole("button", { name: "New idea" }).press("Enter");
  const form = page.getByRole("dialog", { name: "New idea" });
  await expect(form.getByRole("textbox", { name: "Title" })).toBeFocused();
  await form.getByRole("textbox", { name: "Title" }).fill("Gift cards");
  await form
    .getByRole("textbox", { name: "The problem" })
    .fill("Shops sell paper cards.");
  await page.keyboard.press("Escape");
  await expect(
    page.getByText("Your draft is kept. New idea opens it again."),
  ).toBeVisible();

  await page.reload();
  await page.getByRole("button", { name: "New idea" }).press("Enter");
  await expect(form.getByRole("textbox", { name: "Title" })).toHaveValue(
    "Gift cards",
  );
  await form.getByRole("button", { name: "Save draft" }).press("Enter");
  await expect(
    page.getByText(/^IDEA-\d+ is saved as a draft\. Only you can see it\.$/),
  ).toBeVisible();
  const card = page.getByRole("article").filter({ hasText: "Gift cards" });
  await expect(card).toBeVisible();

  await card
    .getByRole("button", { name: /Gift cards/ })
    .first()
    .press("Enter");
  const draft = page.getByRole("dialog", { name: "Gift cards" });
  await draft.getByRole("button", { name: "Delete draft" }).press("Enter");
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Delete draft" })
    .press("Enter");
  await expect(page.getByText("Gift cards")).toHaveCount(0);
});

test("who may not start work suggests an idea with the same form", async ({
  as,
}) => {
  const { page } = await as("sana");
  await page.getByRole("link", { name: "Ideas" }).press("Enter");
  await page.getByRole("button", { name: "Suggest an idea" }).press("Enter");
  const form = page.getByRole("dialog", { name: "Suggest an idea" });
  await form.getByRole("textbox", { name: "Title" }).fill("Night mode");
  await form
    .getByRole("textbox", { name: "The problem" })
    .fill("The screen is bright at night.");
  await form
    .getByRole("button", { name: "Send as a suggestion" })
    .press("Enter");
  await expect(
    page.getByText(/^IDEA-\d+ is sent to .+ in Inbox\.$/),
  ).toBeVisible();
});

test("an idea is read, cancelled and opened again on its page", async ({
  as,
}) => {
  const { page } = await as("priya");
  await page.getByRole("link", { name: "Ideas" }).press("Enter");
  const title = "Merchant payouts dashboard";
  await page.getByRole("button", { name: title }).first().press("Enter");
  await expect(page).toHaveURL(/\/ideas\/IDEA-14$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(title);

  const views = page.getByRole("tablist", { name: "Views of the idea" });
  await views.getByRole("tab", { name: /^Overview/ }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(page).toHaveURL(/tab=requirements$/);
  await expect(
    page.getByRole("article", { name: "Requirements" }),
  ).toContainText("Merchants cannot see when a payout arrives");
  await page.reload();
  await expect(
    views.getByRole("tab", { name: "Requirements" }),
  ).toHaveAttribute("aria-selected", "true");

  await page.getByRole("button", { name: "More actions" }).press("Enter");
  await page.getByRole("menuitem", { name: "Cancel idea" }).press("Enter");
  const dialog = page.getByRole("dialog", { name: "Cancel IDEA-14?" });
  await expect(dialog).toContainText("5 tickets close");
  await dialog.getByRole("button", { name: "Cancel the idea" }).press("Enter");
  await expect(page.getByText("This idea was cancelled")).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).press("Enter");
  await expect(page.getByText("This idea was cancelled")).toHaveCount(0);
  await views.getByRole("tab", { name: /^Tickets/ }).focus();
  await expect(views.getByRole("tab", { name: /^Tickets/ })).toHaveText(
    "Tickets 5",
  );
});

test("who may only look at an idea asks its owner", async ({ as }) => {
  const { page } = await as("meera");
  await page.getByRole("link", { name: "Ideas" }).press("Enter");
  await page
    .getByRole("button", { name: "Refunds overhaul" })
    .first()
    .press("Enter");
  await expect(page.getByText(/^You can view this idea\./)).toBeVisible();
  await page.getByRole("button", { name: "Ask Priya" }).press("Enter");
  const dialog = page.getByRole("dialog", { name: "Ask Priya?" });
  await dialog.getByRole("textbox").fill("Can shipping be refunded too?");
  await dialog.getByRole("button", { name: "Send" }).press("Enter");
  await expect(page.getByText("Sent to Priya.", { exact: true })).toBeVisible();
  await page.getByRole("tab", { name: /^Conversation/ }).focus();
  await expect(page.getByText("Can shipping be refunded too?")).toBeVisible();
});
