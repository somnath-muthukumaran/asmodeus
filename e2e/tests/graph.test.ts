// The plan of a ticket: its parts, the tasks of one, and a change while it waits.
import { expect, test } from "../fixtures.ts";

test("the lead reads the plan and changes it with the keyboard", async ({
  as,
}) => {
  const { page } = await as("kavya");
  await page.goto(new URL("/tickets/PAY-131?tab=graph", page.url()).href);
  await expect(
    page.getByText("3 parts, built to 2 fixed agreements"),
  ).toBeVisible();
  await page.getByRole("button", { name: /^Backend 2 of 6/ }).press("Enter");
  await expect(
    page.getByRole("heading", { name: "Backend graph" }),
  ).toBeVisible();

  // It changes a file of a task before it, and says so.
  const box = page.getByRole("button", { name: /^Refund webhooks/ });
  await expect(box).toContainText("Waits for");
  await box.press("Enter");
  const panel = page.getByRole("complementary", { name: "Task" });
  await expect(panel).toContainText("Refund webhooks");
  await panel.getByRole("button", { name: "Change the plan" }).press("Enter");
  const dialog = page.getByRole("dialog");
  const files = dialog.getByRole("textbox", { name: "Files it may change" });
  const before = await files.inputValue();
  // The same file as a task that it does not wait for.
  await files.fill(`${before}\ntests/contract/refunds.spec.ts`);
  await dialog.getByRole("button", { name: "Save" }).press("Enter");
  await expect(dialog.getByRole("alert")).toContainText("at the same time");
  await dialog
    .getByRole("checkbox", { name: "Agreement tests" })
    .press("Space");
  await dialog.getByRole("button", { name: "Save" }).press("Enter");
  await expect(dialog).toHaveCount(0);
  await expect(panel).toContainText("2 files");
  await expect(panel).toContainText("Agreement tests");
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);

  await page.reload();
  await expect(
    page.getByRole("button", { name: /^Refund webhooks/ }),
  ).toContainText("Agreement tests");
});

test("a question about a task starts in the conversation", async ({ as }) => {
  const { page } = await as("rahul");
  await page.goto(
    new URL("/tickets/PAY-131?tab=graph&part=FE", page.url()).href,
  );
  await page.getByRole("button", { name: /^Refund form/ }).press("Enter");
  const panel = page.getByRole("complementary", { name: "Task" });
  await expect(
    panel.getByRole("button", { name: "Change the plan" }),
  ).toHaveCount(0);
  await panel.getByRole("button", { name: "Ask about it" }).press("Enter");
  await expect(page.getByRole("textbox", { name: /^Ask about/ })).toHaveValue(
    "About Refund form: ",
  );
});
