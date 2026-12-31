import { expect, test } from "../fixtures.ts";

test("a setting is restored from the activity, as a new line", async ({
  as,
}) => {
  const { page } = await as("niklaus");
  const origin = new URL(page.url()).origin;
  await page.goto(`${origin}/settings/costs`);
  await page
    .getByRole("button", { name: /^Limit of Payments Platform/ })
    .press("Enter");
  await page.getByRole("spinbutton", { name: "Dollars a month" }).fill("250");
  await page.getByRole("button", { name: "Save", exact: true }).press("Enter");
  await expect(
    page.getByRole("button", { name: /^Limit of Payments Platform: \$250/ }),
  ).toBeVisible();

  await page.getByRole("link", { name: "Activity" }).press("Enter");
  await page
    .getByRole("button", { name: /You lowered the limit of a month/ })
    .press("Enter");
  await expect(page.getByRole("definition")).toHaveText(["$300", "$250"]);
  await page.getByRole("button", { name: "Restore" }).press("Enter");
  await expect(
    page.getByRole("button", { name: /You raised the limit of a month/ }),
  ).toBeVisible();
  await expect(page.getByText("It is set like this again.")).toBeVisible();
  await page.goto(`${origin}/settings/costs`);
  await expect(
    page.getByRole("button", { name: /^Limit of Payments Platform: \$300/ }),
  ).toBeVisible();
});

test("everybody reads the activity, without amounts they may not see", async ({
  as,
}) => {
  const owner = await as("niklaus");
  await owner.page.goto(`${new URL(owner.page.url()).origin}/settings/costs`);
  await owner.page
    .getByRole("button", { name: /^Limit of the organisation/ })
    .press("Enter");
  await owner.page
    .getByRole("spinbutton", { name: "Dollars a month" })
    .fill("777");
  await owner.page
    .getByRole("button", { name: "Save", exact: true })
    .press("Enter");
  await expect(
    owner.page.getByRole("button", { name: /^Limit of the org.*\$777/ }),
  ).toBeVisible();

  const { page } = await owner.other("sana");
  await page.goto(`${new URL(page.url()).origin}/settings/activity`);
  await page
    .getByRole("button", { name: /changed the limit of a month/ })
    .press("Enter");
  await expect(
    page.getByText("The amounts are for those who may see costs."),
  ).toBeVisible();
  await expect(page.getByText("777")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Restore" })).toHaveCount(0);
});
