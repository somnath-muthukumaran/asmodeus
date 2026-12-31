import { readFileSync } from "node:fs";
import { expect, test } from "../fixtures.ts";

/** What the window of the app allows its page. It also lets in the scripts of the page itself. */
const { csp } = JSON.parse(
  readFileSync(
    new URL("../../apps/desktop/src-tauri/tauri.conf.json", import.meta.url),
    "utf8",
  ),
).app.security;

test("a screen is discussed, and signed with the others", async ({ as }) => {
  const { page } = await as("ishaan");
  const press = (name: string) =>
    page.getByRole("button", { name, exact: true }).press("Enter");
  await page.getByRole("link", { name: "Designs" }).press("Enter");
  await page
    .getByRole("button", { name: /^Open Dispute overview\./ })
    .press("Enter");
  await expect(
    page
      .frameLocator("iframe[title='Picture of Dispute overview']")
      .getByRole("heading", { name: "Dispute of 480.00" }),
  ).toBeVisible();

  await press("Comment");
  await page
    .getByRole("button", { name: /^Place of the new/ })
    .press("ArrowUp");
  await page.getByRole("textbox", { name: "New comment" }).fill("Add a date");
  await press("Post");
  const mine = page
    .getByRole("complementary", { name: "Comments" })
    .getByRole("article", { name: /^You,/ });
  await expect(mine).toContainText("Add a date");
  await expect(
    page.getByRole("button", { name: "Comment 3 by you" }),
  ).toBeVisible();
  await mine.getByRole("button", { name: "Resolve" }).press("Enter");
  await expect(mine).toHaveCount(0);

  await press("Decide");
  // Nobody can say yes before what it is about is there.
  await expect(
    page.getByRole("button", { name: "Yes, like this", exact: true }),
  ).toBeEnabled();
  await press("Yes, like this");
  await page.keyboard.press("Escape");
  await expect(page.getByText("The answer is in.")).toBeVisible();
  // It counts after ten seconds.
  await expect(page.getByText(/^Signed by you\. It is locked/)).toBeVisible({
    timeout: 20_000,
  });
});

test("a text is changed on the screen, marked, and taken back", async ({
  as,
  page: before,
  browserName,
}) => {
  // Chromium takes such an answer for one from another network, and stops there.
  if (browserName === "webkit")
    await before.route(
      (url) => url.pathname === "/",
      async (route) => {
        const response = await route.fetch();
        const headers = {
          ...response.headers(),
          "content-security-policy": `${csp}; script-src 'self' 'unsafe-inline'`,
        };
        await route.fulfill({ response, headers });
      },
    );
  const { page } = await as("ishaan");
  const press = (name: string) =>
    page.getByRole("button", { name, exact: true }).press("Enter");
  await page.getByRole("link", { name: "Designs" }).press("Enter");
  await page
    .getByRole("button", { name: /^Open Dispute overview\./ })
    .press("Enter");
  const talk = page.getByRole("complementary", {
    name: "Talk with the Designer",
  });
  await expect(talk).toContainText("Both screens are drawn.");

  await press("Edit");
  await press("Dispute of 480.00");
  // The heading is as large as on the screen itself.
  const size = await page
    .locator("iframe[title='Texts of Dispute overview']")
    .evaluate((frame) => {
      const inside = (frame as HTMLIFrameElement).contentDocument;
      const heading = inside?.querySelector("h1");
      return heading && inside?.defaultView?.getComputedStyle(heading).fontSize;
    });
  expect(size).toBe("44px");
  await press("Ask the Designer about it");
  await expect(talk).toContainText("“Dispute of 480.00” · Dispute overview");
  await press("Edit text");
  await page
    .getByRole("textbox", { name: "Edit text: Dispute of 480.00" })
    .fill("Dispute of 480.00 dollars");
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("button", { name: "Dispute of 480.00 dollars, Changed" }),
  ).toBeVisible();
  await expect(talk).toContainText("You changed a text on Dispute overview.");

  await talk.getByRole("button", { name: "Undo" }).last().press("Enter");
  await expect(
    page.getByRole("button", { name: "Dispute of 480.00", exact: true }),
  ).toBeVisible();
  await expect(talk).toContainText("Taken back by you");
});
