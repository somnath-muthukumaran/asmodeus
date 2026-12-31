import type { Page } from "playwright/test";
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

/** Opens the agents of the one app that these tests use. */
async function arsenal(page: Page) {
  await page.goto(`${new URL(page.url()).origin}/arsenal`);
  await page.getByRole("button", app).first().press("Enter");
  await page
    .getByRole("button", { name: "Payments Platform", exact: true })
    .press("Enter");
}

test("a draft is asked for by its maker and added by the lead", async ({
  as,
}) => {
  const { page, other } = await as("sana");
  await arsenal(page);
  await page.getByRole("button", { name: "New agent" }).press("Enter");
  await page.getByRole("textbox", { name: "Name" }).fill("Data builder");
  await page
    .getByRole("textbox", { name: "When to use it" })
    .fill("Changes of the database");
  await page.getByRole("button", { name: "Make a draft" }).press("Enter");
  await expect(page.getByText("Only you see this draft")).toBeVisible();

  await page.getByRole("button", { name: "Edit instructions" }).press("Enter");
  await page
    .getByRole("textbox", { name: "Rules: never" })
    .fill("- Touch a migration without asking.");
  await page.getByRole("button", { name: "Review and save" }).press("Enter");
  await expect(
    page.getByText("Touch a migration without asking."),
  ).toBeVisible();
  await page.getByRole("button", { name: "Save the draft" }).press("Enter");
  await expect(page.getByText(/^The draft is saved/)).toBeVisible();

  const { page: lead } = await other("kavya");
  await arsenal(lead);
  await expect(lead.getByRole("button", { name: "Tester" })).toBeVisible();
  await expect(lead.getByRole("button", { name: "Data builder" })).toHaveCount(
    0,
  );
  await page.getByRole("button", { name: "Ask to add it" }).press("Enter");
  await expect(page.getByText(/^Waits until it is added/)).toBeVisible();

  await lead.getByRole("button", { name: "Data builder" }).press("Enter");
  await lead.getByRole("tab", { name: "Instructions" }).press("Enter");
  await expect(
    lead.getByText("Touch a migration without asking."),
  ).toBeVisible();
  await lead.getByRole("button", { name: "Add to Arsenal" }).press("Enter");
  await lead
    .getByRole("alertdialog")
    .getByRole("button", { name: "Add it" })
    .press("Enter");
  await expect(
    lead.getByText(/^Data builder is in Arsenal\. Work that fits/),
  ).toBeVisible();
  await expect(page.getByText(/^Waits until it is added/)).toHaveCount(0);
});

test("a skill is written, used by an agent, changed and deleted", async ({
  as,
}) => {
  const { page, other } = await as("priya");
  await arsenal(page);
  await page.getByRole("link", { name: "Skill library" }).press("Enter");
  await expect(page.getByText("Task briefing")).toBeVisible();
  await page.getByRole("button", { name: "New skill" }).press("Enter");
  await page.getByRole("radio", { name: /^Write it yourself/ }).press("Space");
  await page.getByRole("textbox", { name: "Name" }).fill("Emails to shops");
  await page.getByRole("textbox", { name: "Used for" }).fill("Every email");
  await page
    .getByRole("textbox", { name: "What it says" })
    .fill("# Always\n\n- Name the amount.");
  await page.getByRole("button", { name: "Make a draft" }).press("Enter");
  await expect(page.getByText("Name the amount.")).toBeVisible();

  // Until agents may use it, nobody else sees it.
  const { page: lead } = await other("kavya");
  await arsenal(lead);
  await lead.getByRole("link", { name: "Skill library" }).press("Enter");
  await expect(lead.getByText("Task briefing")).toBeVisible();
  await expect(lead.getByText("Emails to shops")).toHaveCount(0);
  await page.getByRole("button", { name: "Let agents use it" }).press("Enter");
  await lead.getByRole("button", { name: /^Emails to shops/ }).press("Enter");

  await page
    .getByRole("button", { name: "Give it to an agent" })
    .press("Enter");
  await page
    .getByRole("button", { name: "Tester", exact: true })
    .press("Enter");
  await expect(page.getByText(/^Tester uses it from the next/)).toBeVisible();
  await expect(
    lead.getByRole("switch", { name: "Tester uses it" }),
  ).toBeChecked();

  await page.getByRole("button", { name: "Edit", exact: true }).press("Enter");
  await page
    .getByRole("textbox", { name: "What it says" })
    .fill("# Always\n\n- Name the shop.");
  await page.getByRole("button", { name: "Save", exact: true }).press("Enter");
  await expect(lead.getByText("Name the shop.")).toBeVisible();
  await lead.getByRole("tab", { name: "History" }).press("Enter");
  await lead
    .getByRole("button", { name: "Restore version 1", exact: true })
    .press("Enter");
  await lead
    .getByRole("alertdialog")
    .getByRole("button", { name: "Restore" })
    .press("Enter");
  await expect(page.getByText("Name the amount.")).toBeVisible();

  await lead
    .getByRole("button", { name: "More for this skill" })
    .press("Enter");
  await lead.getByRole("menuitem", { name: "Delete" }).press("Enter");
  await lead
    .getByRole("alertdialog")
    .getByRole("button", { name: "Delete" })
    .press("Enter");
  await expect(lead.getByText("Task briefing")).toBeVisible();
  await expect(lead.getByText("Emails to shops")).toHaveCount(0);
});
