import { expect, test } from "../fixtures.ts";

test("Home counts like the menu and the inbox, and a chat begins there", async ({
  as,
}) => {
  const { page } = await as("niklaus");
  const waits = page.getByRole("button", { name: /waits? in Inbox/ });
  const chats = page.getByRole("list", { name: "Your chats" });
  await expect(chats.getByRole("listitem")).toHaveCount(5);
  const count = (await waits.textContent())?.match(/\d+/)?.[0];
  await expect(page.getByRole("link", { name: /^Inbox/ })).toContainText(
    count ?? "none",
  );

  await page.getByRole("button", { name: "Report a bug" }).press("Enter");
  const box = page.getByRole("textbox", { name: /What do you want/ });
  await expect(box).toBeFocused();
  await page.keyboard.type(" the refund mail is late.");
  await page.keyboard.press("Enter");
  await expect(
    page.getByText("Asmodeus is reading your message"),
  ).toBeVisible();
  await expect(
    page.getByRole("textbox", { name: "Reply to Asmodeus" }),
  ).toBeFocused();

  await page.getByRole("link", { name: "Home" }).press("Enter");
  await expect(chats.getByRole("listitem").first()).toContainText(
    "the refund mail is late",
  );
  await waits.press("Enter");
  await expect(
    page.getByText(new RegExp(`^${count} needs? you`)),
  ).toBeVisible();
});

test("a chat is seen by the person who began it, and by nobody else", async ({
  as,
}) => {
  const { page } = await as("kavya");
  await expect(page.getByText(/No chats yet/)).toBeVisible();
});

test("the line of Home has the numbers of Running, and the first card of Inbox", async ({
  as,
}) => {
  const { page } = await as("niklaus");
  const line = page.getByText(/works? by (itself|themselves)|no agent works/);
  const said = Number(
    /(\d+) agent/.exec((await line.textContent()) ?? "")?.[1] ?? 0,
  );
  const shown = page.getByRole("group", { name: "Most urgent" });
  const urgent = shown.getByRole("button");
  await expect(urgent).toHaveCount(1);
  const text = await urgent.textContent();
  await page.getByRole("link", { name: /^Inbox/ }).press("Enter");
  const first = page.locator("[data-entry]").first();
  await expect(first).toBeVisible();
  // The same question stands first there.
  expect(await first.textContent()).toContain(
    text?.slice(0, 30).trim() ?? "none",
  );
  const running = page.getByRole("link", { name: /^Running/ });
  if (said) await expect(running).toContainText(String(said));
});
