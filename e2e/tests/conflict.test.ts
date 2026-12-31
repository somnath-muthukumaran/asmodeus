import type { JobDelivery, TicketConflict } from "@asmodeus/contracts";
import { type App, expect, test } from "../fixtures.ts";

const path = "src/emails/refund.ts";
const page = "/tickets/PAY-34?tab=changes&conflict=1";
const versions = { base: "1", skills: "1", rules: "1" };

async function ask<T>(app: App, to: string, body?: unknown, token?: string) {
  const response = await fetch(app.url + to, {
    method: body ? "POST" : "GET",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${app.session}`,
      ...(token && { "Job-Token": token }),
    },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
  if (!response.ok) throw new Error(`${to}: ${await response.text()}`);
  return (response.status === 204 ? undefined : await response.json()) as T;
}

/** Hands in what the tests said, as a runner does. */
async function checked(app: App, outcome: "passed" | "failed") {
  const working: string[] = [];
  for (;;) {
    const given = await ask<JobDelivery | undefined>(app, "/jobs/take", {
      computer: "mac",
      working,
      versions,
    });
    if (!given) throw new Error("No check waits.");
    const { job, token } = given;
    working.push(job.id);
    if (!job.settledOnly) continue;
    await ask(
      app,
      "/commands/hand-in",
      {
        commandId: crypto.randomUUID(),
        jobId: job.id,
        delivery: job.delivery,
        versions,
        checks: [],
        documents: [],
        usage: [],
        handover: { done: [], open: [], needs: [] },
        testRuns: [
          {
            repositoryId: job.repositoryId,
            commit: "c".repeat(40),
            outcome,
            known: [],
            unreliable: [],
            ...(outcome === "failed" && {
              failure: {
                check: "Tests",
                expected: "They pass",
                happened: "1 of 14 fails: the currency is missing.",
                log: "",
                tried: [],
              },
            }),
          },
        ],
      },
      token,
    );
    return;
  }
}

test("a conflict is settled by hand, with the keyboard, after its types and tests", async ({
  as,
}) => {
  const app = await as("sana");
  const { page: window } = app;
  await window.goto(new URL("/inbox", window.url()).href);
  const ticket = (
    await ask<{ id: string; number: string }[]>(app, "/tickets")
  ).find((one) => one.number === "PAY-34");
  await window.goto(new URL(`/inbox?item=${ticket?.id}`, window.url()).href);
  await window.getByRole("button", { name: "See the conflict" }).press("Enter");
  const conflict = window.getByRole("region", { name: "Merge conflict" });
  await expect(
    conflict.getByRole("heading", { name: /changed the same code/ }),
  ).toBeFocused();
  await expect(conflict.getByText(path)).toHaveCount(0);
  await conflict
    .getByRole("button", { name: "Settle it yourself" })
    .press("Enter");
  await expect(conflict.getByText(path)).toBeVisible();
  await conflict
    .getByRole("radio", { name: "Only this ticket" })
    .press("Space");
  const result = conflict.getByRole("textbox", { name: "Result" });
  await expect(result).toHaveValue(/refund\.currency/);
  await expect(result).not.toHaveValue(/reasonOf|<<<<|\|\|\|\|/);

  const check = conflict.getByRole("button", { name: /^Check/ });
  await check.press("Enter");
  await expect(check).toHaveText(/Checking/);
  await checked(app, "failed");
  await expect(conflict.getByText(/the currency is missing/)).toBeVisible();
  await expect(conflict.getByText(/Nothing is saved/)).toBeVisible();

  await result.focus();
  await window.keyboard.press("ControlOrMeta+ArrowDown");
  await window.keyboard.type("// Both hold.");
  await expect(conflict.getByText("Edited by hand.")).toBeVisible();
  await check.press("Enter");
  await expect(check).toHaveText(/Checking/);
  await checked(app, "passed");
  await conflict
    .getByRole("button", { name: "Use this result" })
    .press("Enter");
  const dialog = window.getByRole("dialog", { name: "Use this result?" });
  await dialog.getByRole("button", { name: "Use this result" }).press("Enter");
  await expect(window.getByText(/^Conflict settled/)).toBeVisible();
  await expect
    .poll(
      async () =>
        (await ask<TicketConflict>(app, `/tickets/${ticket?.id}/conflict`))
          .conflict,
    )
    .toBeUndefined();
});

test("who may not settle a conflict reads both versions", async ({ as }) => {
  const { page: window } = await as("ishaan");
  await window.goto(new URL(page, window.url()).href);
  const conflict = window.getByRole("region", { name: "Merge conflict" });
  await expect(
    conflict.getByText(
      "A developer or the Lead settles this. It is in their Inbox.",
    ),
  ).toBeVisible();
  await window
    .getByRole("button", { name: "Show the code" })
    .first()
    .press("Enter");
  await expect(
    conflict.getByRole("region", { name: "As main has it" }),
  ).toContainText("reasonOf(refund)");
  await expect(
    conflict.getByRole("button", { name: /Builder|Check|Use/ }),
  ).toHaveCount(0);
});
