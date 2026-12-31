import { expect, test } from "../fixtures.ts";

test("a release is made, gets a ticket, and its history says so", async ({
  as,
}) => {
  const { page } = await as("kavya");
  await page.getByRole("link", { name: "Tickets" }).press("Enter");
  await page.getByRole("button", { name: "New release" }).press("Enter");
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox", { name: "Name" }).fill("Spring fixes");
  await dialog.getByLabel("Date").fill("2020-01-01");
  await expect(dialog.getByText("This date is in the past.")).toBeVisible();
  await dialog.getByLabel("Date").fill("2099-01-01");
  await dialog.getByRole("button", { name: "Create release" }).press("Enter");

  await expect(
    page.getByRole("heading", { level: 1, name: "Spring fixes" }),
  ).toBeVisible();
  await expect(
    page.getByRole("region", { name: "No tickets yet" }),
  ).toBeVisible();

  // From the release that is late, one moves over.
  await page.getByRole("link", { name: "Tickets" }).press("Enter");
  await page
    .getByRole("button", { name: "Open the release Refunds launch" })
    .press("Enter");
  await page
    .getByRole("button", { name: "Actions for Partial refunds" })
    .press("Enter");
  await page
    .getByRole("menuitem", { name: "Move to another release" })
    .press("Enter");
  await dialog.getByRole("radio", { name: /Spring fixes/ }).press("Space");
  await dialog.getByRole("button", { name: /^Move/ }).press("Enter");
  await expect(dialog).toBeHidden();
  await page.getByRole("tab", { name: "History" }).press("Enter");
  await expect(page.getByText("You took out Partial refunds.")).toBeVisible();
});

test("a line of the release note is written, and opens its ticket", async ({
  as,
}) => {
  const { page } = await as("kavya");
  await page.getByRole("link", { name: "Tickets" }).press("Enter");
  await page
    .getByRole("button", { name: "Open the release Refunds launch" })
    .press("Enter");
  await page.getByRole("tab", { name: "Release note" }).press("Enter");
  const note = page.getByRole("region", { name: "Release note" });
  await expect(note.getByRole("heading", { name: "New" })).toBeVisible();
  await note.getByRole("button", { name: "Edit" }).press("Enter");
  await note
    .getByRole("textbox", { name: "Line for Partial refunds" })
    .fill("Support can refund a part of a payment.");
  await note.getByRole("button", { name: "Save" }).press("Enter");
  const line = note.getByRole("listitem").filter({
    hasText: "Support can refund a part of a payment.",
  });
  await expect(line).toBeVisible();
  await line.getByRole("button").press("Enter");
  await expect(
    page.getByRole("heading", { level: 1, name: "Partial refunds" }),
  ).toBeVisible();
});

test("a person ticks what comes after the release", async ({ as }) => {
  const { page } = await as("kavya");
  await page.goto(new URL("/releases/PAY-R3", page.url()).href);
  const pack = page.getByRole("region", { name: "Go-live pack" });
  await expect(pack.getByRole("status")).toHaveText("0 of 9 done");
  await pack.getByText("How to do it").first().press("Enter");
  await expect(pack.getByText(/^Create an account there/)).toBeVisible();
  await pack
    .getByRole("button", { name: "Done: Choose where the app runs" })
    .press("Enter");
  await expect(pack.getByRole("status")).toHaveText("1 of 9 done");
  await pack
    .getByRole("button", { name: "Open again: Choose where the app runs" })
    .press("Enter");
  await expect(pack.getByRole("status")).toHaveText("0 of 9 done");
});
