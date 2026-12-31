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
    page.getByText("Your draft is kept. New idea opens it again.", {
      exact: true,
    }),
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

test("requirements are read, changed, commented on and signed", async ({
  as,
}) => {
  const { page } = await as("priya");
  await page.getByRole("link", { name: "Ideas" }).press("Enter");
  await page
    .getByRole("button", { name: "Refunds overhaul" })
    .first()
    .press("Enter");
  const views = page.getByRole("tablist", { name: "Views of the idea" });
  await views.getByRole("tab", { name: /^Overview/ }).focus();
  await page.keyboard.press("ArrowRight");
  const text = page.getByRole("article", { name: "Requirements" });

  // A point that is marked holds the yes back, until it is settled.
  const point = text.getByText("Every refund has a reason from a fixed list");
  await point.selectText();
  await point.dispatchEvent("mouseup");
  await text.getByRole("button", { name: "Not like this" }).press("Enter");
  await text
    .getByRole("textbox", { name: "What should be different?" })
    .fill("The list has to be free to change");
  await text.getByRole("button", { name: "Mark it" }).press("Enter");
  await expect(page.getByText(/1 point is marked/)).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Ask for changes" }),
  ).toBeVisible();
  await text.getByRole("button", { name: "Resolve" }).press("Enter");

  // What was suggested is answered before the whole is signed.
  await text.getByRole("button", { name: "Reject" }).press("Enter");
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Reject" })
    .press("Enter");
  await expect(text.getByRole("button", { name: "Reject" })).toHaveCount(0);

  // One yes closes the card here and in Inbox.
  const inbox = page.getByRole("link", { name: /^Inbox/ });
  // The number stands there twice: to be seen, and to be heard.
  const waiting = async () =>
    Number((await inbox.textContent())?.match(/(\d) waiting/)?.[1]);
  const before = await waiting();
  await page.getByRole("button", { name: "Decide" }).press("Enter");
  const panel = page.getByRole("dialog", { name: "Is this what you want?" });
  await expect(panel.getByText("PAY-131 Partial refunds")).toBeVisible();
  await expect(
    panel.getByText(/Point 6 is now: Tax is worked out/),
  ).toBeVisible();
  for (const one of await panel.getByRole("button", { name: /^Right/ }).all()) {
    await one.press("Enter");
  }
  await panel.getByRole("button", { name: /^Yes/ }).press("Enter");
  await expect(
    page.getByText(/^v\d+ is signed\. An edit starts a new version\.$/),
    // The answer can be taken back until then.
  ).toBeVisible({ timeout: 15_000 });
  // The question about the ticket goes to those who build it.
  await expect.poll(waiting).toBe(before - 1);

  // An edit after the yes makes a new version, and the number of each point stays.
  await text
    .getByRole("button", { name: "Edit What it must do" })
    .press("Enter");
  await text.getByRole("button", { name: "Add a point" }).press("Enter");
  await text.getByRole("textbox").last().fill("Support sees who refunded");
  await text.getByRole("button", { name: "Save", exact: true }).press("Enter");
  await expect(text.getByText("Support sees who refunded")).toBeVisible();
  await expect(page.getByText("v3", { exact: true })).toBeVisible();
  await expect(panel).toHaveCount(0);
});

test("versions are compared, a suggestion is accepted, and a yes names what it changes", async ({
  as,
}) => {
  const { page } = await as("priya");
  await page.getByRole("link", { name: "Ideas" }).press("Enter");
  await page
    .getByRole("button", { name: "Refunds overhaul" })
    .first()
    .press("Enter");
  const views = page.getByRole("tablist", { name: "Views of the idea" });
  await views.getByRole("tab", { name: /^Overview/ }).focus();
  await page.keyboard.press("ArrowRight");
  const text = page.getByRole("article", { name: "Requirements" });
  await expect(page.getByText(/v1 is in use until this one/)).toBeVisible();

  await page.getByRole("button", { name: "Compare with v1" }).press("Enter");
  const both = page.getByRole("article", { name: "Requirements, v1 and v2" });
  await expect(both.getByText("Shipping can be refunded")).toBeVisible();
  await expect(both.getByText("Every refund has a reason")).toHaveCount(0);
  await page
    .getByRole("checkbox", { name: "Only what changed" })
    .press("Space");
  await expect(both.getByText("Every refund has a reason")).toBeVisible();
  await page.getByRole("button", { name: "Stop comparing" }).press("Enter");

  await page
    .getByRole("button", { name: "Go to the suggestion" })
    .press("Enter");
  const one = text.getByRole("region", { name: "The agent suggests this" });
  await one.getByRole("button", { name: "Accept" }).press("Enter");
  await expect(one).toHaveCount(0);
  await expect(text.getByText(/the tax of the shipping is/)).toBeVisible();
  await expect(
    page.getByText("A yes marks 1 ticket as out of date"),
  ).toBeVisible();
});

test("requirements are read while an agent writes them, stopped and gone on with", async ({
  as,
}) => {
  const { page } = await as("priya");
  await page.getByRole("link", { name: "Ideas" }).press("Enter");
  await page
    .getByRole("button", { name: "Refund reasons report" })
    .first()
    .press("Enter");
  const views = page.getByRole("tablist", { name: "Views of the idea" });
  await views.getByRole("tab", { name: /^Overview/ }).focus();
  await page.keyboard.press("ArrowRight");
  const text = page.getByRole("article", { name: "Requirements" });
  await expect(
    text.getByText("It can be narrowed to one product"),
  ).toBeVisible();
  await expect(
    text.getByText(/The agent writes “Business checks” now/),
  ).toBeVisible();
  await page.getByRole("button", { name: "Stop writing" }).press("Enter");
  await expect(text.getByText(/The finished ones stay/)).toBeVisible();
  await expect(
    text.getByText("It can be narrowed to one product"),
  ).toBeVisible();
  await page.getByRole("button", { name: "Go on writing" }).press("Enter");
  await expect(
    text.getByText(/The agent writes “Business checks” now/),
  ).toBeVisible();
});

test("requirements of one's own with 40 points stay quick", async ({ as }) => {
  const { page } = await as("priya");
  await page.getByRole("link", { name: "Ideas" }).press("Enter");
  await page.getByRole("button", { name: "New idea" }).first().press("Enter");
  const form = page.getByRole("dialog");
  await form.getByRole("textbox").first().fill("Exports that people can plan");
  await form.getByRole("textbox").nth(1).fill("An export starts only by hand.");
  await form.getByRole("button", { name: /^Send to/ }).press("Enter");
  await page
    .getByRole("button", { name: "Exports that people can plan" })
    .first()
    .press("Enter");
  await page.getByRole("tab", { name: "Requirements" }).first().focus();
  await page.getByRole("button", { name: "Bring your own" }).press("Enter");
  const dialog = page.getByRole("dialog", { name: "Bring your own" });
  const points = Array.from(
    { length: 40 },
    (_, i) => `${i + 1}. An export can be planned for hour ${i + 1} of a week`,
  );
  await dialog
    .getByRole("textbox", { name: "Text" })
    .fill(`# Exports\n\n## What it must do\n\n${points.join("\n")}\n`);
  await dialog.getByRole("button", { name: "Hand it in" }).press("Enter");
  const text = page.getByRole("article", { name: "Requirements" });
  await expect(text.getByText("hour 40 of a week")).toBeAttached();
  const late = await text.evaluate(async (box) => {
    const times: number[] = [];
    let last = performance.now();
    for (let at = 0; at < 60; at++) {
      box.scrollTop = (at / 60) * box.scrollHeight;
      await new Promise((done) => requestAnimationFrame(done));
      times.push(performance.now() - last);
      last = performance.now();
    }
    return times.sort((a, b) => a - b)[Math.floor(times.length / 2)] ?? 0;
  });
  // Half of the screens a person sees come at least 30 times a second.
  expect(late).toBeLessThan(34);
});

test("two ideas that change the same screen are both warned", async ({
  as,
}) => {
  const { page } = await as("ishaan");
  const warning = page.getByText("Another change touches the same screen");
  await page.getByRole("link", { name: "Ideas" }).press("Enter");
  await page
    .getByRole("button", { name: /Dispute evidence uploads/ })
    .first()
    .press("Enter");
  await expect(warning).toBeVisible();
  await page
    .getByRole("tablist", { name: "Views of the idea" })
    .getByRole("tab", { name: "Screen map" })
    .press("Enter");
  const after = page.getByRole("region", { name: "With this idea" });
  await expect(after.getByText("Every dispute with its last")).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Today" }).getByText("Disputes"),
  ).toHaveCount(0);

  // A comment belongs to its row, and is counted there.
  await after
    .getByRole("button", { name: "Comment on Disputes", exact: true })
    .press("Enter");
  const field = page.getByRole("textbox", { name: "About Disputes" });
  await expect(field).toBeFocused();
  await field.fill("Next to Payments?");
  await field.press("Enter");
  await expect(
    after.getByRole("button", { name: "Comment on Disputes, 1 so far" }),
  ).toBeVisible();

  // The other idea names this one.
  await after.getByRole("button", { name: /IDEA-7/ }).press("Enter");
  await expect(page).toHaveURL(/\/ideas\/IDEA-7\?tab=map$/);
  await expect(warning).toBeVisible();
  await expect(after.getByRole("button", { name: /IDEA-16/ })).toBeVisible();

  // The comment goes with the note when the map is sent back.
  await after.getByRole("button", { name: /IDEA-16/ }).press("Enter");
  await page.getByRole("button", { name: "Decide" }).press("Enter");
  const panel = page.getByRole("dialog", { name: "Menu and screens" });
  await expect(panel.getByText("You decide")).toBeVisible();
  await expect(
    panel.getByRole("button", { name: "Yes, like this" }),
  ).toBeVisible();
  await expect(
    panel.getByRole("button", { name: "Ask for changes" }),
  ).toBeVisible();
});

test("a split names what waits, and a gap in it stops the yes", async ({
  as,
}) => {
  const { page, url, session } = await as("priya");
  await page.getByRole("link", { name: "Ideas" }).press("Enter");
  await page
    .getByRole("button", { name: /Merchant payouts dashboard/ })
    .first()
    .press("Enter");
  const tabs = page.getByRole("tablist", { name: "Views of the idea" });
  await tabs.getByRole("tab", { name: "Tickets" }).press("Enter");
  await expect(page.getByText("Can start now · 3")).toBeVisible();
  await expect(page.getByText("Waiting for screens · 2")).toBeVisible();
  await expect(
    page.getByText(
      /waits for the screen Delay alert · waits for Payout delay detection job/,
    ),
  ).toBeVisible();
  await expect(
    page.getByText(/5 tickets · all 10 points and screens covered/),
  ).toBeVisible();

  // Without the ledger one point has no ticket.
  const ask = async (path: string, body?: object) => {
    const answer = await fetch(`${url}${path}`, {
      ...(body && { method: "POST", body: JSON.stringify(body) }),
      headers: {
        authorization: `Bearer ${session}`,
        "content-type": "application/json",
      },
    });
    expect(answer.ok).toBe(true);
    return answer.json();
  };
  const tickets: { id: string; number: string }[] = await ask("/tickets");
  await ask("/commands/cancel", {
    commandId: crypto.randomUUID(),
    itemKind: "ticket",
    itemId: tickets.find((one) => one.number === "PAY-160")?.id,
  });
  await expect(
    page.getByText("Nothing builds “3. The amounts are the same as in"),
  ).toBeVisible();
  await page.getByRole("button", { name: "Decide" }).press("Enter");
  const panel = page.getByRole("dialog", { name: "Plan and price" });
  await panel.getByRole("button", { name: /^Start the work/ }).press("Enter");
  await expect(
    panel.getByText(/Nothing builds this yet: Point 3/),
  ).toBeVisible();
});
