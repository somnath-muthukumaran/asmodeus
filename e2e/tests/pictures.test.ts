// Every page that has a wanted picture, opened as the same person, in the same
// app and at the same thing as that picture.
import type { Locator, Page } from "playwright/test";
import { compare } from "../compare.ts";
import { type App, expect, type Name, test } from "../fixtures.ts";
import { answerMessage, type Wish } from "../runner.ts";

type Picture = {
  /** Without a name the person works alone. */
  as?: Name;
  /** From Home to what the picture shows. */
  open?: (page: Page, app: App) => Promise<unknown>;
  /** What is there when the page is. */
  shows: (page: Page) => Locator;
};

const menu = (name: RegExp) => (page: Page) =>
  page.getByRole("link", { name }).press("Enter");
const inbox = menu(/^Inbox/);
const tickets = menu(/^Tickets/);
const ideas = menu(/^Ideas/);
const card = (question: RegExp) => async (page: Page) => {
  await inbox(page);
  await page.getByRole("button", { name: question }).first().press("Enter");
};
const ticket = (title: string, tab?: string) => async (page: Page) => {
  await tickets(page);
  await page.getByRole("button", { name: title }).first().press("Enter");
  if (tab) await page.getByRole("tab", { name: tab }).press("Enter");
};
const idea = (title: string) => async (page: Page) => {
  await ideas(page);
  await page.getByRole("button", { name: title }).first().press("Enter");
};
/** The card that was chosen is the first one of the pane. */
const first = (page: Page) => page.getByRole("article").first();

const pictures: Record<string, Picture> = {
  home: {
    as: "niklaus",
    shows: (page) => page.getByRole("list", { name: "Your chats" }),
  },
  "home-two-wishes": {
    as: "niklaus",
    open: async (page, app) => {
      const box = page.getByRole("textbox", { name: /What do you want/ });
      await box.fill(
        "Let customers pay an order in parts. And fix the typo on the receipt.",
      );
      await box.press("Enter");
      const wish = (kind: Wish["kind"], understood: string): Wish => ({
        kind,
        understood,
        risks: [],
        sure: true,
      });
      await answerMessage(app, [
        wish("idea", "Let customers pay an order in parts"),
        wish("quick_fix", "Fix the typo on the receipt"),
      ]);
    },
    shows: (page) => page.getByText("It is a missing feature"),
  },
  inbox: {
    as: "niklaus",
    open: inbox,
    shows: (page) => page.getByRole("button", { name: /Chargeback alerts/ }),
  },
  "alone-inbox": {
    open: inbox,
    shows: (page) => page.getByRole("group", { name: "Inbox" }),
  },
  "inbox-stuck": {
    as: "sana",
    open: card(/bank's test system/),
    shows: (page) => first(page).getByText("Try again"),
  },
  "gate-what": {
    as: "priya",
    open: card(/want for Refunds overhaul/),
    shows: (page) => first(page).getByText(/^Tax is rounded/),
  },
  "gate-plan-and-price": {
    as: "kavya",
    open: card(/Merchant payouts worth/),
    shows: (page) => first(page).getByText("Payout ledger API"),
  },
  "ideas-board": {
    as: "priya",
    open: ideas,
    shows: (page) => page.getByRole("button", { name: "Saved cards redesign" }),
  },
  "idea-overview": {
    as: "priya",
    open: idea("Refunds overhaul"),
    shows: (page) => page.getByRole("tablist", { name: "Stages" }),
  },
  "idea-requirements": {
    as: "priya",
    open: async (page) => {
      await idea("Refunds overhaul")(page);
      await page.getByRole("tab", { name: "Requirements" }).first().focus();
    },
    shows: (page) =>
      page
        .getByRole("article", { name: "Requirements" })
        .getByRole("heading", { name: "4. What it must do" }),
  },
  "alone-idea": {
    open: idea("Merchant payouts dashboard"),
    shows: (page) => page.getByRole("tablist", { name: "Stages" }),
  },
  "idea-new": {
    as: "priya",
    open: async (page) => {
      await ideas(page);
      await page.getByRole("radio", { name: "List" }).press("Space");
      await page.getByRole("button", { name: "New idea" }).press("Enter");
    },
    shows: (page) => page.getByRole("dialog", { name: "New idea" }),
  },
  "ideas-list": {
    as: "priya",
    open: async (page) => {
      await ideas(page);
      await page.getByRole("radio", { name: "List" }).press("Space");
    },
    shows: (page) =>
      page.getByRole("button", { name: "Refund reasons report" }),
  },
  "tickets-list": {
    as: "kavya",
    open: tickets,
    shows: (page) => page.getByRole("button", { name: "Partial refunds" }),
  },
  "tickets-board": {
    as: "kavya",
    open: async (page) => {
      await tickets(page);
      await page.getByRole("radio", { name: "Board" }).press("Space");
    },
    shows: (page) =>
      page
        .getByRole("group", { name: "Tickets", exact: true })
        .getByText("Partial refunds"),
  },
  "ticket-conversation": {
    as: "kavya",
    open: ticket("Partial refunds"),
    shows: (page) => page.getByRole("tabpanel").getByText("Allow for this run"),
  },
  "alone-ticket": {
    open: ticket("Partial refunds"),
    shows: (page) => page.getByRole("tabpanel").getByText("Allow for this run"),
  },
  "ticket-overview": {
    as: "kavya",
    open: ticket("Partial refunds", "Overview"),
    shows: (page) => page.getByRole("tabpanel").getByText("payments-api"),
  },
  "ticket-documents": {
    as: "kavya",
    open: ticket("Partial refunds", "Documents"),
    shows: (page) =>
      page.getByRole("article", { name: "Brief" }).getByText(/faulty/),
  },
  running: {
    as: "niklaus",
    open: menu(/^Running/),
    shows: (page) =>
      page.getByRole("group", { name: "Runs" }).getByText("Partial refunds"),
  },
  "ticket-two-repositories": {
    as: "sana",
    open: ticket("Refund API v2", "Overview"),
    shows: (page) => page.getByRole("tabpanel").getByText("web-shop"),
  },
};

for (const [name, picture] of Object.entries(pictures))
  test(`looks like the picture ${name}`, async ({ as, alone }) => {
    const app = picture.as ? await as(picture.as) : await alone();
    const { page } = app;
    await page.getByRole("button", { name: /Switch app/ }).press("Enter");
    await page
      .getByRole("menuitemradio", { name: /Payments Platform/ })
      .press("Enter");
    // What was just said would lie on the picture.
    await expect(page.getByText(/^Switched to/)).toHaveCount(0, {
      timeout: 15_000,
    });
    await picture.open?.(page, app);
    await compare(page, name, picture.shows(page));
  });
