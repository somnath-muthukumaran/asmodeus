import { expect, test } from "../fixtures.ts";

test("every view of the costs has the same sum, and a limit is set", async ({
  as,
}) => {
  const { page } = await as("niklaus");
  await page.getByRole("button", { name: "Settings" }).press("Enter");
  await page.getByRole("link", { name: "Costs", exact: true }).press("Enter");
  const all = page.getByRole("row", { name: /^Everything/ });
  const amount = async () =>
    /\$[\d,.]+\d/.exec((await all.textContent()) ?? "")?.[0];
  await expect(all).toBeVisible();
  const sum = await amount();
  await expect(
    page.getByRole("radio", { name: new RegExp(`^This month \\${sum}`) }),
  ).toBeVisible();
  for (const by of ["Ticket", "Person", "Provider"]) {
    await page.getByRole("radio", { name: by, exact: true }).press("Space");
    await expect(page.getByRole("columnheader", { name: by })).toBeVisible();
    expect(await amount()).toBe(sum);
  }

  await page.getByRole("radio", { name: "App", exact: true }).press("Space");
  await page
    .getByRole("button", { name: /^Limit of the organisation/ })
    .press("Enter");
  await page.getByRole("spinbutton", { name: "Dollars a month" }).fill("400");
  await page.getByRole("button", { name: "Save", exact: true }).press("Enter");
  await expect(
    page.getByRole("radio", { name: /^This month .* left of \$400$/ }),
  ).toBeVisible();

  const saved = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download table" }).press("Enter");
  expect((await saved).suggestedFilename()).toMatch(/^costs-[a-z]+\.csv$/);
});

test("who may not see amounts asks, and the Owner hears of it", async ({
  as,
}) => {
  const { page, other } = await as("sana");
  await page.goto(`${new URL(page.url()).origin}/settings/costs`);
  await expect(page.getByText("Your work is within budget")).toBeVisible();
  await expect(page.getByRole("main")).not.toContainText("$");
  await page.getByRole("button", { name: /^Ask the Owner/ }).press("Enter");
  await expect(page.getByText("You have asked to see them.")).toBeVisible();

  const owner = await other("niklaus");
  await owner.page
    .getByRole("link", { name: /^Inbox/ })
    .first()
    .press("Enter");
  await expect(
    owner.page.getByText(/asks to see what the AI work costs\.$/).first(),
  ).toBeVisible();
});
