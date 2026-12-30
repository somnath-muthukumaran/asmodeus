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
