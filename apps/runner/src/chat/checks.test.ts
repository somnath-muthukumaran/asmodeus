import type { ToolCheckResult } from "@asmodeus/contracts";
import { expect, test, vi } from "vitest";
import { Away, Refused } from "../jobs/server.ts";
import { createChecks } from "./checks.ts";

const works: ToolCheckResult = { found: "works" };

function made(asked: string[][]) {
  const reported: [string, ToolCheckResult][] = [];
  const server = {
    toolsToCheck: vi.fn(async () => asked.shift() ?? []),
    toolChecked: vi.fn(async (tool: string, body: ToolCheckResult) => {
      reported.push([tool, body]);
    }),
  };
  return { server, reported };
}

test("checks only what somebody asked for, all at the same time", async () => {
  const { server, reported } = made([[], ["claude", "codex"]]);
  let ends = () => {};
  const slow = new Promise<void>((done) => {
    ends = done;
  });
  const check = vi.fn(async (tool: string) => {
    if (tool === "claude") await slow;
    return works;
  });
  const checks = createChecks({ server, check, idle: 1 });
  await vi.waitFor(() => expect(reported).toEqual([["codex", works]]));
  ends();
  await vi.waitFor(() => expect(reported).toHaveLength(2));
  expect(check).toHaveBeenCalledTimes(2);
  await checks.close();
});

test("a check that breaks is a failure in words of our own", async () => {
  const { server, reported } = made([["codex"]]);
  const checks = createChecks({
    server,
    check: async () => {
      throw new Error("secret path");
    },
    idle: 1,
  });
  await vi.waitFor(() =>
    expect(reported).toEqual([
      ["codex", { found: "failed", reason: "It could not be checked." }],
    ]),
  );
  await checks.close();
});

test("says it again when the server was away, and not when it refuses", async () => {
  const { server, reported } = made([["claude"], ["codex"]]);
  server.toolChecked
    .mockRejectedValueOnce(new Away("gone"))
    .mockImplementation(async (tool, body) => {
      if (tool === "codex") throw new Refused("not_found", "Nobody asked.");
      reported.push([tool, body]);
    });
  const checks = createChecks({ server, check: async () => works, idle: 1 });
  await vi.waitFor(() => expect(reported).toEqual([["claude", works]]));
  await vi.waitFor(() => expect(server.toolChecked).toHaveBeenCalledTimes(3));
  await checks.close();
  const calls = server.toolChecked.mock.calls.length;
  await new Promise((done) => setTimeout(done, 20));
  expect(server.toolChecked).toHaveBeenCalledTimes(calls);
});
