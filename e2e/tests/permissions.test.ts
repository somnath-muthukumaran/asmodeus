import type { Page } from "playwright/test";
import { expect, test } from "../fixtures.ts";

const permissions = async (page: Page) => {
  await page.getByRole("button", { name: "Settings" }).press("Enter");
  // The title takes the focus when a page opens, and a key would go there.
  await expect(
    page.getByRole("heading", { name: "Strategies", level: 1 }),
  ).toBeFocused();
  await page
    .getByRole("link", { name: "People and roles", exact: true })
    .press("Enter");
  await expect(
    page.getByRole("heading", { name: "People and roles" }),
  ).toBeFocused();
  await page.getByRole("tab", { name: "Permissions" }).focus();
  await page.keyboard.press("Enter");
};

test("a box changes what an open window shows, and is undone", async ({
  as,
}) => {
  const { page, other } = await as("niklaus");
  const sana = await other("sana");
  const designs = sana.page.getByRole("link", { name: /^Designs/ });
  await expect(designs).toBeVisible();

  await permissions(page);
  const box = page.getByRole("button", { name: /^Developer, Designs/ });
  await box.press("Enter");
  await page.getByRole("menuitemradio", { name: /^Off/ }).press("Enter");
  await expect(
    page.getByText("Developer: designs is now Off.", { exact: true }),
  ).toBeVisible();
  await expect(designs).toHaveCount(0);
  await expect(box).toHaveAccessibleName(
    "Developer, Designs: Off, changed from the default",
  );
  // A page that was closed to them is not opened by its address either.
  await sana.page.evaluate(() => {
    history.pushState(null, "", "/designs");
    dispatchEvent(new PopStateEvent("popstate"));
  });
  await expect(sana.page.getByRole("heading", { name: "Designs" })).toHaveCount(
    0,
  );
  await expect(sana.page).not.toHaveURL(/designs/);

  await page.getByRole("button", { name: "Undo" }).press("Enter");
  await expect(designs).toBeVisible();
  await expect(box).toHaveAccessibleName("Developer, Designs: View");
});

test("who can say yes changes for one app, and never becomes nobody", async ({
  as,
}) => {
  const { page } = await as("niklaus");
  await permissions(page);
  const design = page.getByRole("switch", { name: /^Design, Look/ });
  await expect(design).toBeChecked();
  await design.press("Space");
  await expect(
    page.getByText(/Someone must be able to decide this/).first(),
  ).toBeVisible();
  await expect(design).toBeChecked();

  await page.getByRole("switch", { name: /^Lead, Look/ }).press("Space");
  await expect(page.getByRole("switch", { name: /^Lead, Look/ })).toBeChecked();
  await page
    .getByRole("button", { name: "Reset Lead to the default access" })
    .press("Enter");
  await expect(
    page.getByRole("switch", { name: "Lead, Look", exact: true }),
  ).not.toBeChecked();
  // The names of the roles stay in view at the end of the table.
  await page
    .getByRole("switch", { name: /^QA, Changes to a protected/ })
    .scrollIntoViewIfNeeded();
  await expect(
    page.getByRole("columnheader", { name: "Admin" }),
  ).toBeInViewport();
});
