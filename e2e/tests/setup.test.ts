import { expect, test } from "../fixtures.ts";
import { startMadeUp } from "../runner.ts";

test("Setup finds the coding tools and comes back to its step", async ({
  alone,
}) => {
  const app = await alone();
  const { page } = app;
  const runner = startMadeUp(app);
  try {
    await page.goto(new URL("/setup", page.url()).href);
    const name = page.getByLabel("Organisation name");
    await name.fill("  ");
    const go = page.getByRole("button", { name: "Continue" });
    await expect(go).toBeDisabled();
    await name.fill("Acme Works");
    await page.getByRole("radio", { name: "QA" }).press("Space");
    await go.press("Enter");

    const second = page.getByRole("heading", { name: /^Connect the AI/ });
    await expect(second).toBeFocused();
    await expect(page.getByText("Works", { exact: true })).toHaveCount(1, {
      timeout: 15_000,
    });
    await page.getByRole("button", { name: "How to sign in" }).press("Enter");
    await expect(page.getByText("codex login")).toBeVisible();
    await page
      .getByRole("button", { name: "Check Codex again" })
      .press("Enter");
    await expect(page.getByText(/tiny task got no answer/)).toBeVisible({
      timeout: 15_000,
    });
    await page.getByRole("button", { name: "Try Codex again" }).press("Enter");
    await expect(page.getByText("Works", { exact: true })).toHaveCount(2, {
      timeout: 15_000,
    });

    // Closed in the middle: the app opens again at the same step.
    await page.goto(new URL("/", page.url()).href);
    await expect(second).toBeVisible();
    await page.getByRole("button", { name: "Skip to the app" }).press("Enter");
    await expect(page.getByRole("link", { name: "Home" })).toBeVisible();
    await page.goto(new URL("/", page.url()).href);
    await expect(page.getByText("Acme Works").first()).toBeVisible();
  } finally {
    runner.stop();
  }
});

test("people are invited with a role, and the person still works alone", async ({
  alone,
}) => {
  const app = await alone();
  const { page, url, session } = app;
  const runner = startMadeUp(app);
  const go = page.getByRole("button", { name: "Continue" });
  try {
    await page.goto(new URL("/setup", page.url()).href);
    await page.getByLabel("Organisation name").fill("Acme Works");
    await go.press("Enter");
    await page.getByRole("heading", { name: /^Connect the AI/ }).waitFor();
    await expect(go).toBeEnabled({ timeout: 15_000 });
  } finally {
    runner.stop();
  }
  await go.press("Enter");
  const start = page.getByRole("heading", { name: /^How do you want/ });
  await expect(start).toBeFocused();
  await page.getByRole("button", { name: "Skip for now" }).press("Enter");
  await expect(
    page.getByRole("heading", { name: "Invite your team" }),
  ).toBeFocused();
  await page.getByLabel("Email").fill("kim@example.com");
  await page.getByRole("radio", { name: "Design" }).press("Space");
  await page.getByRole("button", { name: "Keep 1 invitation" }).press("Enter");
  await expect(
    page.getByRole("heading", { name: "Acme Works is ready" }),
  ).toBeFocused();
  await expect(page.getByText("Only you, for now · 1 invited")).toBeVisible();
  await page.getByRole("button", { name: "Go to Home" }).press("Enter");
  await expect(page.getByRole("link", { name: "Home" })).toBeVisible();
  // What was done in Setup is ticked on Home by itself.
  const steps = page.getByRole("region", { name: "Your first steps" });
  await expect(steps.getByText("1 more person in your team")).toBeVisible();
  await expect(steps.getByRole("button", { name: "Invite" })).toHaveCount(0);
  const me = await fetch(`${url}/me`, {
    headers: { Authorization: `Bearer ${session}` },
  });
  expect((await me.json()).alone).toBe(true);
});
