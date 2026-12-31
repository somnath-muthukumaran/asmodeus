import type { Locator, Page } from "playwright/test";
import { expect, test } from "../fixtures.ts";

/** A key on a button that still waits for its data does nothing. */
const enter = async (button: Locator) => {
  await expect(button).toBeEnabled();
  await button.press("Enter");
};

const people = async (page: Page) => {
  await enter(page.getByRole("button", { name: "Settings" }));
  // The title takes the focus when a page opens, and a key would go there.
  await expect(
    page.getByRole("heading", { name: "Strategies", level: 1 }),
  ).toBeFocused();
  await page
    .getByRole("link", { name: "People and roles", exact: true })
    .press("Enter");
  await expect(
    page.getByRole("heading", { name: "People and roles" }),
  ).toBeVisible();
};

test("a role changes in an open window, and somebody who leaves is signed out", async ({
  as,
}) => {
  const { page, other } = await as("niklaus");
  const rahul = await other("rahul");
  const settings = rahul.page.getByRole("button", { name: "Settings" });
  await expect(
    rahul.page.getByRole("link", { name: /^Inbox/ }).first(),
  ).toBeVisible();
  await expect(settings).toHaveCount(0);

  await people(page);
  const list = page.getByRole("group", { name: "People" });
  await enter(list.getByRole("button", { name: /Rahul/ }));
  await page.getByRole("radio", { name: "Admin" }).press("Space");
  const asked = page.getByRole("region", { name: "Change the role" });
  await expect(asked).toContainText("Gains:");
  await enter(asked.getByRole("button", { name: "Change role" }));
  await expect(
    page.getByText("Rahul is now an Admin.", { exact: true }),
  ).toBeVisible();
  await expect(settings).toBeVisible();

  await enter(page.getByRole("button", { name: "Deactivate Rahul" }));
  const dialog = page.getByRole("dialog", { name: "Deactivate Rahul?" });
  await expect(dialog).toContainText("Who takes");
  await enter(dialog.getByRole("button", { name: "Deactivate", exact: true }));
  await expect(
    list.getByRole("listitem").filter({ hasText: "Rahul" }),
  ).toContainText("Deactivated");
  // Their window closes at once, and shows nothing of the team any more.
  await expect(rahul.page.getByRole("link", { name: /^Inbox/ })).toHaveCount(0);
});

test("a stand-in decides for somebody who is away", async ({ as }) => {
  const { page, other } = await as("niklaus");
  await people(page);
  await enter(
    page
      .getByRole("group", { name: "People" })
      .getByRole("button", { name: /Priya/ }),
  );
  await enter(page.getByRole("button", { name: "Name a stand-in" }));
  const dialog = page.getByRole("dialog", { name: "Who stands in for Priya?" });
  await enter(dialog.getByRole("button", { name: /^Stand-in: / }));
  await enter(page.getByRole("button", { name: /^Ishaan/ }));
  await enter(dialog.getByRole("button", { name: "Name the stand-in" }));
  await expect(
    page.getByText(/Priya is away until .* Ishaan can decide too/),
  ).toBeVisible();

  const ishaan = await other("ishaan");
  await ishaan.page
    .getByRole("link", { name: /^Inbox/ })
    .first()
    .press("Enter");
  await expect(
    ishaan.page.getByText(/Priya is away until/).first(),
  ).toBeVisible();
});

test("somebody is invited, and the invitation is cancelled", async ({ as }) => {
  const { page } = await as("niklaus");
  await people(page);
  const invite = page.getByRole("button", { name: "Invite people" });
  await enter(invite);
  const dialog = page.getByRole("dialog", { name: "Invite people" });
  await dialog
    .getByRole("textbox", { name: "Email" })
    .fill("noor@northwind.dev");
  await dialog.getByRole("radio", { name: "Design" }).press("Space");
  await enter(dialog.getByRole("button", { name: "Send invite" }));
  await expect(
    page.getByRole("complementary", { name: "Details of noor" }),
  ).toContainText("Invited as Design");
  await enter(page.getByRole("button", { name: "Cancel invite" }));
  await enter(
    page
      .getByRole("alertdialog")
      .getByRole("button", { name: "Cancel invite" }),
  );
  await expect(
    page.getByRole("group", { name: "People" }).getByText("noor@northwind.dev"),
  ).toHaveCount(0);
});
