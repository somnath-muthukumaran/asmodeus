import { randomUUID } from "node:crypto";
import type { Inbox } from "@asmodeus/contracts";
import { type App, expect, test } from "../fixtures.ts";

const ask = async <T>(app: App, path: string, body?: unknown) => {
  const response = await fetch(app.url + path, {
    ...(body ? { method: "POST", body: JSON.stringify(body) } : {}),
    headers: {
      Authorization: `Bearer ${app.session}`,
      "Content-Type": "application/json",
    },
  });
  if (!response.ok) throw new Error(`${path}: ${await response.text()}`);
  return (await response.json()) as T;
};

test("the inbox lists what is urgent and opens it beside the list", async ({
  as,
}) => {
  const { page } = await as("niklaus");
  await page.getByRole("link", { name: /^Inbox/ }).press("Enter");
  const stopped = page.getByRole("region", { name: "Work is stopped" });
  const card = stopped.getByRole("button", { name: /Chargeback alerts/ });
  await card.press("Enter");
  const pane = page.getByRole("region", { name: "Reading pane" });
  await expect(pane.getByRole("button", { name: /Open the/ })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(pane).toHaveCount(0);
  await expect(card).toBeFocused();
});

test("what is decided elsewhere leaves the list at once", async ({ as }) => {
  const app = await as("ishaan");
  await app.page.getByRole("link", { name: /^Inbox/ }).press("Enter");
  const { cards } = await ask<Inbox>(app, "/inbox");
  const me = await ask<{ person: { id: string } }>(app, "/me");
  const mine = cards.find(
    ({ decision, waitsForIds }) =>
      decision.kind === "look" && waitsForIds.includes(me.person.id),
  );
  if (!mine) throw new Error("Nothing waits for Ishaan in the sample.");
  const waiting = app.page
    .getByRole("region", { name: "Waiting for you" })
    .getByText(mine.decision.question);
  await expect(waiting).toBeVisible();
  await ask(app, "/commands/decide", {
    commandId: randomUUID(),
    decisionId: mine.decision.id,
    answer: "yes",
    versions: mine.decision.versions,
    commits: mine.decision.commits,
  });
  await expect(waiting).toHaveCount(0);
});

test("what pops up is chosen once, for every computer", async ({ as }) => {
  const app = await as("sana");
  const second = await app.other("sana");
  await app.page.getByRole("link", { name: /^Inbox/ }).press("Enter");
  await app.page.getByRole("button", { name: "More actions" }).press("Enter");
  await app.page
    .getByRole("menuitem", { name: "Desktop notifications: None" })
    .press("Enter");
  await expect(
    app.page.getByText("Desktop notifications: None.", { exact: true }),
  ).toBeVisible();
  await second.page.getByRole("link", { name: /^Inbox/ }).press("Enter");
  await second.page
    .getByRole("button", { name: "More actions" })
    .press("Enter");
  await expect(
    second.page.getByRole("menuitem", { name: /None.*Chosen now/ }),
  ).toBeVisible();
});
