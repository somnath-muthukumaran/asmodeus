import type { RunPart, RunRecipe } from "@asmodeus/contracts";
import { expect, test, vi } from "vitest";
import { openNeeded } from "./open.ts";
import { type Asked, DidNotStart, type Running } from "./run.ts";

const address = "https://billing.test.example.com";
const service = (id: string, more: Partial<RunPart> = {}): RunPart => ({
  repositoryId: id,
  kind: "opens",
  start: "go",
  settings: [],
  ...more,
});
const recipe: RunRecipe = {
  parts: [
    service("billing", {
      testEnvironment: { address, personId: "p", at: "2026-01-01T00:00:00Z" },
    }),
    service("web", {
      needs: [{ repositoryId: "billing", setting: "BILLING_URL" }],
    }),
  ],
};
const described = [
  {
    fromRepositoryId: "web",
    toRepositoryId: "billing",
    kind: "openapi" as const,
    file: "api.yaml",
  },
];

/** Billing never starts on this computer. */
function computer() {
  const asked: Asked[] = [];
  const open = vi.fn(async (one: Asked) => {
    asked.push(structuredClone(one));
    const away = { ...one.standIns, ...one.elsewhere };
    if (!("billing" in away))
      throw new DidNotStart("billing", "start", "No.", "");
    return {} as Running;
  });
  return { asked, apps: { open } };
}
const go = (more: Partial<Parameters<typeof openNeeded>[0]>) =>
  openNeeded({
    apps: computer().apps,
    recipe,
    changed: ["web"],
    agreements: described,
    folders: async () => ({}),
    read: async () => "paths: {}",
    ...more,
  });

test("a test environment answers when a person opens a result", async () => {
  const { asked, apps } = computer();
  const elsewhere = vi.fn();
  const replaced = vi.fn();
  await go({ apps, elsewhere, replaced });
  expect(asked.map((one) => one.elsewhere)).toEqual([{}, { billing: address }]);
  expect(elsewhere).toHaveBeenCalledWith(["billing"]);
  expect(replaced).not.toHaveBeenCalled();
});

test("agents get the description, never the test environment", async () => {
  const { asked, apps } = computer();
  const replaced = vi.fn();
  await go({ apps, replaced });
  expect(asked.every((one) => !Object.keys(one.elsewhere ?? {}).length)).toBe(
    true,
  );
  expect(replaced).toHaveBeenCalledWith(["billing"]);
});

test("what was changed is never taken from a test environment", async () => {
  await expect(
    go({ changed: ["billing"], elsewhere: vi.fn() }),
  ).rejects.toThrow(DidNotStart);
});
