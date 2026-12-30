// Made-up results for connecting code in the sample: no file is read and
// nothing is started.
import { setTimeout as sleep } from "node:timers/promises";
import type { FoundRepository, ToolHere } from "@asmodeus/contracts";
import type { Handle } from "../src/connect/loop.ts";

const repository = (
  name: string,
  more: Partial<FoundRepository>,
): FoundRepository => ({
  key: name,
  name,
  place: `~/code/shop/${name}`,
  git: "ready",
  unsaved: 0,
  mainBranch: "main",
  commit: "0000000000000000000000000000000000000000",
  languages: ["TypeScript"],
  protectedFiles: [".env*", "*.pem", "secrets/**"],
  hasTests: true,
  hasRules: true,
  run: { kind: "tests_only", settings: [] },
  missing: [],
  ...more,
});

export const madeUpRepositories: FoundRepository[] = [
  repository("web", {
    unsaved: 2,
    hasRules: false,
    rules: "# Rules for agents\n\n## Commands\n\n- Test: `npm test`\n",
    run: {
      kind: "opens",
      install: "npm ci",
      test: "npm test",
      start: "npm run dev -- --port {port}",
      settings: [],
    },
  }),
  repository("billing", {
    languages: ["Java 21"],
    run: {
      kind: "opens",
      test: "sh mvnw test",
      start: "SERVER_PORT={port} sh mvnw spring-boot:run",
      settings: ["DATABASE_URL"],
    },
    missing: [{ name: "Java 21", command: "brew install openjdk@21" }],
  }),
];

export function createMadeUpHandle(time = 1200): Handle {
  return async (work, { signal, report }) => {
    const pause = () => sleep(time, undefined, { signal });
    await pause();
    if (work.do === "look") await report({ found: madeUpRepositories });
    else if (work.do === "start") {
      const keys = work.repositories.map((one) => one.key);
      await report({
        start: {
          done: false,
          doing: `Running the tests of ${keys[0] ?? "web"}`,
          parts: keys.map((key) => ({ key, went: "waiting" })),
        },
      });
      await pause();
      await report({
        start: {
          done: true,
          parts: work.repositories.map(({ key, missing }) =>
            missing.length
              ? {
                  key,
                  went: "not_started",
                  problem: `${missing[0]?.name} is not on this computer.`,
                }
              : {
                  key,
                  went: "started",
                  tests: { outcome: "passed", passed: 12, failed: [] },
                },
          ),
        },
      });
    } else if (work.do === "save_changes")
      await report({
        saved: "saved-2026-01-31",
        found: madeUpRepositories,
      });
    else if (work.do !== "stop") await report({ found: madeUpRepositories });
  };
}

const price = { input: 3, output: 15 };

/** Two tools whose models have a known price. */
export const madeUpToolsHere: ToolHere[] = [
  {
    tool: "claude",
    ready: true,
    usedUp: false,
    models: { small: "claude-sonnet-5-5", standard: "claude-sonnet-5-5" },
    listed: ["claude-sonnet-5-5"],
    prices: [{ model: "claude-sonnet-5-5", ...price }],
  },
  {
    tool: "codex",
    ready: true,
    usedUp: false,
    models: { small: "gpt-5", standard: "gpt-5" },
    listed: ["gpt-5"],
    prices: [{ model: "gpt-5", input: 1.25, output: 10 }],
  },
];
