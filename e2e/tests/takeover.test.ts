import { spawn } from "node:child_process";
import { join } from "node:path";
import { expect, test } from "../fixtures.ts";

const madeUp = join(import.meta.dirname, "../../apps/runner/dev/main.ts");

test("a person takes a task over and hands it back", async ({ as }) => {
  const { page, url, session, data } = await as("niklaus");
  // The runner of the sample: it answers, and starts no coding tool.
  const runner = spawn(process.execPath, [madeUp, "--app"], {
    env: { PATH: process.env.PATH ?? "", ASMODEUS_DATA: data },
    stdio: ["pipe", "ignore", "inherit"],
  });
  runner.stdin.write(`${JSON.stringify({ secret: session, server: url })}\n`);
  try {
    await page.getByRole("link", { name: "Tickets" }).press("Enter");
    await page.getByRole("button", { name: /Partial refunds/ }).press("Enter");
    await page.getByRole("tab", { name: "Overview" }).press("Enter");
    // The one that works, and not the one that is stuck.
    await page.getByRole("button", { name: "Take over" }).nth(1).press("Enter");
    const take = page.getByRole("dialog", { name: "Take over Backend 3?" });
    await take.getByRole("button", { name: "Take over" }).press("Enter");
    await page.getByRole("button", { name: "Finishing its step" }).waitFor();
    await page
      .getByRole("button", { name: "Hand back" })
      .waitFor({ timeout: 15_000 });
    await expect(page.getByText("With you").first()).toBeVisible();

    await page.getByRole("link", { name: "Home" }).press("Enter");
    await page
      .getByRole("button", { name: /You have (had )?Backend 3 of Partial/ })
      .press("Enter");
    const back = page.getByRole("dialog", { name: /^Hand back Backend 3/ });
    await back.getByText("src/refunds/service.ts").waitFor({ timeout: 15_000 });
    await back.getByText(/^Tests on your changes: 1 failed/).waitFor();
    await back
      .getByRole("radio", { name: /The task is finished/ })
      .press("Space");
    const finish = back.getByRole("button", { name: "Finish the task" });
    await expect(finish).toBeDisabled();
    await back.getByRole("radio", { name: /Continue the task/ }).press("Space");
    await back.getByRole("button", { name: "Hand back" }).press("Enter");
    await expect(back).toBeHidden();
    await expect(
      page.getByRole("button", { name: /Backend 3 of Partial/ }),
    ).toBeHidden({ timeout: 15_000 });
  } finally {
    runner.stdin.end();
    runner.kill();
  }
});
