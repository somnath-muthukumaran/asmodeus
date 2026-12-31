// From a sentence to a ticket: read by an agent, moved to an app, and made only
// after a yes. And the short way, for what is clear already.
import { type App, expect, test } from "../fixtures.ts";
import { answerMessage } from "../runner.ts";

const tickets = async (app: App) => {
  const response = await fetch(new URL("/tickets", app.url), {
    headers: { Authorization: `Bearer ${app.session}` },
  });
  return (await response.json()) as { title: string; kind: string }[];
};

test("a wish becomes a ticket after a yes", async ({ as }) => {
  const app = await as("kavya");
  const { page } = app;
  const box = page.getByRole("textbox", { name: /What do you want/ });
  await box.fill("Fix the typo on the receipt page");
  await box.press("Enter");
  await expect(
    page.getByText("Asmodeus is reading your message"),
  ).toBeVisible();
  await answerMessage(app, [
    {
      kind: "quick_fix",
      understood: "Fix the typo on the receipt page",
      risks: [],
      sure: true,
    },
  ]);

  const card = page.getByRole("article", { name: /Fix the typo/ });
  await expect(card).toBeVisible();
  await expect(card.getByRole("button", { name: /^Yes/ })).toHaveCount(0);
  const before = (await tickets(app)).length;
  await page
    .getByRole("button", { name: "Payments Platform", exact: true })
    .press("Enter");
  await expect(page.getByText(/It cannot be made private again/)).toBeVisible();
  await page.getByRole("button", { name: "Move the chat" }).press("Enter");
  const yes = card.getByRole("button", { name: "Yes, do it" });
  await expect(yes).toBeVisible();
  await expect(card.getByText(/^under \$1|^\$/)).toBeVisible();
  expect(await tickets(app)).toHaveLength(before);
  await yes.press("Enter");
  await expect(
    card.getByText(/started by you in Payments Platform/),
  ).toBeVisible();
  expect(await tickets(app)).toHaveLength(before + 1);
});

test("a bug is written down with the keyboard", async ({ as }) => {
  const app = await as("rahul");
  const { page } = app;
  await page.getByRole("link", { name: /^Tickets/ }).press("Enter");
  await page.getByRole("button", { name: "New ticket" }).press("Enter");
  const dialog = page.getByRole("dialog", { name: "New ticket" });
  await expect(dialog.getByRole("textbox", { name: "Title" })).toBeFocused();
  await page.keyboard.type("Refund email shows the wrong currency");
  await page.keyboard.press("Enter");
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText(/^PAY-\d+ created/)).toBeVisible();
  expect(await tickets(app)).toContainEqual(
    expect.objectContaining({
      title: "Refund email shows the wrong currency",
      kind: "bug",
    }),
  );
});

test("a suggestion becomes an idea that both see", async ({ as }) => {
  const sana = await as("sana");
  const { page } = sana;
  const box = page.getByRole("textbox", { name: /What do you want/ });
  await box.fill("Merchants should see why customers send things back");
  await box.press("Enter");
  await answerMessage(sana, [
    {
      kind: "idea",
      understood: "Show merchants the reasons for refunds",
      risks: [],
      sure: true,
    },
  ]);
  const card = page.getByRole("article", { name: /Show merchants/ });
  await page
    .getByRole("button", { name: "Payments Platform", exact: true })
    .press("Enter");
  await page.getByRole("button", { name: "Move the chat" }).press("Enter");
  await card.getByRole("button", { name: "Send to Product" }).press("Enter");
  await expect(page.getByText("Product decides when it starts.")).toBeVisible();
  await expect(card.getByRole("button", { name: /^Open IDEA-/ })).toBeVisible();

  const { page: priya } = await sana.other("priya");
  await priya.getByRole("link", { name: /^Inbox/ }).press("Enter");
  await priya
    .getByRole("button", { name: /Show merchants the reasons/ })
    .first()
    .press("Enter");
  await priya.getByRole("button", { name: "Yes, do it" }).press("Enter");

  // It counts once the time to undo it is over. Nobody loads the page again.
  await expect(page.getByText("Product decides when it starts.")).toHaveCount(
    0,
    { timeout: 30_000 },
  );
  await card.getByRole("button", { name: /^Open IDEA-/ }).press("Enter");
  await priya.getByRole("link", { name: /^Ideas/ }).press("Enter");
  await priya
    .getByRole("button", { name: /Show merchants the reasons/ })
    .first()
    .press("Enter");
  for (const one of [page, priya])
    await expect(
      one.getByRole("heading", { name: /Show merchants the reasons/ }).first(),
    ).toBeVisible();
});
