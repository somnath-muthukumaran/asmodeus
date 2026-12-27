import { expect, it } from "vitest";
import { checkedBeforeWork } from "./ready.ts";
import type { ToolKey, ToolState } from "./types.ts";

function pretend(outcome: () => ToolState) {
  let installed = "1";
  const passed = new Map<ToolKey, string>();
  const checks: ToolKey[] = [];
  return {
    checks,
    update(version: string) {
      installed = version;
    },
    async check(tool: ToolKey) {
      checks.push(tool);
      await new Promise((done) => setTimeout(done, 5));
      const state = outcome();
      if (state.state === "works") passed.set(tool, installed);
      return state;
    },
    mayWork: async (tool: ToolKey) => passed.get(tool) === installed,
  };
}
const works: ToolState = { state: "works", version: "1", models: [] };

it("checks a tool once before its first work, and again after an update", async () => {
  const tools = pretend(() => works);
  const checked: ToolKey[] = [];
  const mayWork = checkedBeforeWork(tools, {
    checked: (tool) => checked.push(tool),
  });
  expect(await Promise.all([mayWork("codex"), mayWork("codex")])).toEqual([
    true,
    true,
  ]);
  expect(await mayWork("codex")).toBe(true);
  expect(tools.checks).toEqual(["codex"]);
  tools.update("2");
  expect(await mayWork("codex")).toBe(true);
  expect(tools.checks).toEqual(["codex", "codex"]);
  expect(checked).toEqual(["codex", "codex"]);
});

it("gives no work to a tool that did not pass, and tries it again later", async () => {
  let time = 0;
  let state: ToolState = { state: "failed", reason: "The space has a hole." };
  const said: string[] = [];
  const tools = pretend(() => state);
  const mayWork = checkedBeforeWork(tools, {
    now: () => time,
    again: 100,
    log: (text) => said.push(text),
  });
  expect(await mayWork("opencode")).toBe(false);
  time = 99;
  expect(await mayWork("opencode")).toBe(false);
  expect(tools.checks).toHaveLength(1);
  expect(said.join()).toContain("The space has a hole.");
  state = works;
  time = 100;
  expect(await mayWork("opencode")).toBe(true);
});
