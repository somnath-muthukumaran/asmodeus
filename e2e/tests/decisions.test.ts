import type { Inbox } from "@asmodeus/contracts";
import { type App, expect, test } from "../fixtures.ts";

const read = async <T>(app: App, path: string) => {
  const response = await fetch(app.url + path, {
    headers: { Authorization: `Bearer ${app.session}` },
  });
  if (!response.ok) throw new Error(`${path}: ${await response.text()}`);
  return (await response.json()) as T;
};

/** Opens a card of the inbox by its question. */
const open = async (app: App, question: RegExp) => {
  const { cards } = await read<Inbox>(app, "/inbox");
  const found = cards.find(({ decision }) => question.test(decision.question));
  if (!found) throw new Error(`No card asks ${question}.`);
  await app.page.evaluate((id) => {
    history.pushState(null, "", `/inbox?item=${id}`);
    dispatchEvent(new PopStateEvent("popstate"));
  }, found.item.id);
  const card = app.page.getByRole("article", { name: question });
  await expect(card).toBeVisible();
  const now = async () =>
    (await read<Inbox>(app, "/inbox")).cards.find(
      ({ decision }) => decision.id === found.decision.id,
    )?.decision;
  return { card, now };
};

test("a price is signed with its limit, and others still have to", async ({
  as,
}) => {
  const app = await as("kavya");
  const { card, now } = await open(app, /Merchant payouts worth/);
  await expect(card.getByText("Payout ledger API")).toBeVisible();
  await card.getByRole("radio", { name: "Only the risky ones" }).press("Space");
  await card
    .getByRole("button", { name: /^Start the work for up to/ })
    .press("Enter");
  await expect(card.getByText(/You signed/).first()).toBeVisible();
  const signed = await now();
  expect(signed?.limit).toBe(45);
  expect(signed?.tries).toBe("risky");
  expect(signed?.state).toBe("signed_by_one");
  await expect(card.getByRole("button", { name: /^Start the/ })).toHaveCount(0);
});

test("a wrong assumption goes back with a note", async ({ as }) => {
  const app = await as("priya");
  const { card, now } = await open(app, /want for Refunds overhaul/);
  const row = card.getByRole("group", { name: /^Tax is rounded/ });
  await row.getByRole("button", { name: "Not right" }).press("Enter");
  await card.getByRole("button", { name: "Ask for changes" }).press("Enter");
  await expect(card.getByRole("textbox")).toHaveValue(/^Not right: Tax is/);
  await card.getByRole("button", { name: "Send back" }).press("Enter");
  await expect(card.getByText("Sent back", { exact: true })).toBeVisible();
  expect((await now())?.state).toBe("sent_back");
  await card.getByRole("button", { name: "Undo" }).press("Enter");
  await expect(
    card.getByRole("button", { name: "Yes, that is it" }),
  ).toBeVisible();
  expect((await now())?.state).toBe("waiting");
});

test("a stuck agent gets one of four answers", async ({ as }) => {
  const app = await as("sana");
  const { card, now } = await open(app, /bank's test system/);
  const again = card.getByRole("button", { name: "Try again", exact: true });
  await again.press("Enter");
  await app.page.keyboard.type("Use the new test account.");
  await card.getByRole("button", { name: "Yes, try again" }).press("Enter");
  await expect(card.getByText("Done", { exact: true })).toBeVisible();
  expect((await now())?.answer).toBe("try_again");
});

test("who may not decide sees who can, and no button", async ({ as }) => {
  const app = await as("ishaan");
  const { card } = await open(app, /Merchant payouts worth/);
  await expect(card.getByText("View only")).toBeVisible();
  await expect(card.getByText(/Priya/).first()).toBeVisible();
  await expect(
    card.getByRole("button", { name: /^Start|^Ask|^More/ }),
  ).toHaveCount(0);
  await card.getByRole("button", { name: "Who decides what" }).press("Enter");
  await expect(
    app.page.getByRole("dialog", { name: "Who decides what" }),
  ).toContainText("The Owner can stand in for any role.");
});

test("a result is accepted, and before that asked about when nobody opened it", async ({
  as,
}) => {
  const app = await as("sana");
  const { card, now } = await open(app, /refund email show the right amount/);
  await expect(
    card.getByRole("button", { name: "Review and accept" }),
  ).toBeVisible();
  const accept = card.getByRole("button", { name: "Accept", exact: true });
  await expect(accept).toBeEnabled();
  await accept.press("Enter");
  await expect(card.getByText(/You have not opened it yet/)).toBeVisible();
  expect((await now())?.signatures).toHaveLength(0);
  await card.getByRole("button", { name: "Accept anyway" }).press("Enter");
  await expect(card.getByText(/You signed|You answered/).first()).toBeVisible();
  expect((await now())?.signatures).toHaveLength(1);
});

test("a new wish goes back as one, and who may not see costs sees no price", async ({
  as,
}) => {
  const app = await as("sana");
  const { card, now } = await open(app, /refund email show the right amount/);
  await card.getByRole("button", { name: "Ask for changes" }).press("Enter");
  await card
    .getByRole("radio", { name: /something else as well/ })
    .press("Space");
  await expect(card.getByText(/^Estimate:/)).toHaveCount(0);
  // The answers at the bottom of the window cover nothing of the form.
  await expect
    .poll(async () => {
      const [send, row] = await Promise.all(
        ["Send back", "Ask for changes"].map((name) =>
          card.getByRole("button", { name }).boundingBox(),
        ),
      );
      return !!send && !!row && send.y > 0 && send.y + send.height <= row.y;
    })
    .toBe(true);
  await card.getByRole("textbox").fill("Show the date of the refund too");
  await card.getByRole("button", { name: "Send back" }).press("Enter");
  await expect(card.getByText("Sent back", { exact: true })).toBeVisible();
  const sent = await now();
  expect(sent?.state).toBe("sent_back");
  expect(sent?.sentBackWhy).toBe("new_wish");
});
