import { expect, test } from "../fixtures.ts";
import { startMadeUp } from "../runner.ts";

test("Pause all stops every agent until somebody continues", async ({ as }) => {
  const app = await as("niklaus");
  const { page } = app;
  const runner = startMadeUp(app);
  try {
    await page.getByRole("link", { name: /^Running/ }).press("Enter");
    const heading = page.getByText(/^\d+ working/);
    await expect(heading).toHaveText(/^6 working/);
    await page.getByRole("button", { name: "Pause all" }).press("Enter");
    const ask = page.getByRole("alertdialog", { name: "Pause all agents?" });
    await expect(ask).toContainText("6 agents stop now");
    await ask.getByRole("button", { name: "Pause all" }).press("Enter");
    await expect(heading).toHaveText(/^0 working/, { timeout: 10_000 });
    await expect(page.getByText(/^You paused all agents at/)).toBeVisible();
    await page.getByRole("button", { name: "Continue all" }).press("Enter");
    await expect(heading).toHaveText(/^6 working/, { timeout: 10_000 });
  } finally {
    runner.stop();
  }
});

test("a person who may not steer a run asks its owner", async ({ as }) => {
  const { page } = await as("sana");
  await page.getByRole("link", { name: /^Running/ }).press("Enter");
  await page.getByRole("button", { name: "Ask Rahul" }).first().press("Enter");
  await expect(
    page.getByText("Rahul has your question in Inbox.", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Asked Rahul" }).first(),
  ).toBeDisabled();
});
