import { expect, test } from "../fixtures.ts";

const app = { name: "App: choose" };

test("agents are changed together, and a lead sees it at once", async ({
  as,
}) => {
  const { page, other } = await as("niklaus");
  const origin = new URL(page.url()).origin;
  await page.goto(`${origin}/arsenal`);
  await page.getByRole("button", app).first().press("Enter");
  await page
    .getByRole("button", { name: "Payments Platform", exact: true })
    .press("Enter");

  await page.getByRole("button", { name: /^Effort: / }).press("Enter");
  await page.getByRole("button", { name: "Low", exact: true }).press("Enter");
  const agents = page.getByRole("navigation", { name: "Agents" });
  await agents.getByRole("button", { name: "Reviewer" }).press("Enter");
  await page.getByRole("switch", { name: "Package manager" }).press("Space");
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Give it" })
    .press("Enter");
  await expect(page.getByText("2 changes not saved")).toBeVisible();

  const { page: lead } = await other("kavya");
  await lead.goto(`${origin}/arsenal`);
  await lead.getByRole("button", app).first().press("Enter");
  await lead
    .getByRole("button", { name: "Payments Platform", exact: true })
    .press("Enter");
  // Nothing holds before it is saved.
  await expect(
    lead.getByRole("button", { name: "Effort: Medium" }),
  ).toBeVisible();

  await page.getByRole("button", { name: "Save changes" }).press("Enter");
  await expect(page.getByText(/^Saved\. New tasks use it/)).toBeVisible();
  await expect(lead.getByRole("button", { name: "Effort: Low" })).toBeVisible();

  await lead
    .getByRole("button", { name: "Restore the built-in setup" })
    .press("Enter");
  await expect(
    lead.getByRole("button", { name: "Effort: Medium" }),
  ).toBeVisible();
});
