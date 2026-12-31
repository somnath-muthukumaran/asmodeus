import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { CostLine } from "@asmodeus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import {
  buildServer,
  createWorld,
  handedIn,
  slow,
  until,
  type World,
} from "../../jobs/testing/world.ts";
import type { Step } from "../../providers/types.ts";
import { leftBy } from "./left.ts";
import { planOver } from "./plan.ts";
import { planWindows, windowsIn } from "./windows.ts";

const hour = 60 * 60_000;

describe("a plan that is used up", () => {
  const now = new Date(2026, 5, 10, 14, 0).getTime();
  const at = (...date: [number, number, number, number, number?]) =>
    new Date(...date).getTime();

  it.each([
    ["You've hit your usage limit. Try again in 3 hours.", now + 3 * hour],
    [
      "You've hit your usage limit. Try again in 2 days 4 hours 5 minutes.",
      now + 52 * hour + 5 * 60_000,
    ],
    ["You've hit your session limit · resets 6pm", at(2026, 5, 10, 18)],
    ["You've hit your weekly limit · resets 9:30am", at(2026, 5, 11, 9, 30)],
    [
      "You've hit your weekly limit · resets Jun 14, 3pm (UTC)",
      Date.UTC(2026, 5, 14, 15),
    ],
    [
      `Claude AI usage limit reached|${Math.floor(now / 1000) + 600}`,
      Math.floor(now / 1000) * 1000 + 600_000,
    ],
    ["insufficient_quota: You exceeded your current quota", now + hour / 2],
    // A time that cannot be right is not believed.
    ["Usage limit reached. Try again in 900 days.", now + hour / 2],
    ["Usage limit reached, resets 3pm (Mars/Base)", now + hour / 2],
  ])("is known from “%s”", (reason, until) => {
    expect(planOver(reason, now)).toBe(until);
  });

  it.each([
    "429 Too Many Requests",
    "Overloaded",
    "Quota exceeded for requests per minute",
    "The service ended.",
  ])("is not what “%s” means", (reason) => {
    expect(planOver(reason, now)).toBeUndefined();
  });
});

it("writes down what an agent left, when it could not", () => {
  const steps: Step[] = [
    {
      type: "file",
      id: "1",
      path: "/work/web/a.ts",
      status: "done",
      cursor: 1,
    },
    { type: "file", id: "2", path: "b.ts", status: "failed", cursor: 2 },
    {
      type: "command",
      id: "3",
      command: "npm test",
      status: "failed",
      cursor: 3,
    },
    { type: "text", text: "Next I repair the test.", cursor: 4 },
  ];
  const left = leftBy(steps, "/work/web");
  expect(left).toContain("- a.ts");
  expect(left).not.toContain("b.ts");
  expect(left).not.toContain("/work");
  expect(left).toContain("npm test (failed)");
  expect(left).toContain("Next I repair the test.");
  expect(leftBy([], "/work/web")).toBe("");
});

describe("the periods of a plan", () => {
  const now = Date.now();
  const row = (limits: unknown) =>
    JSON.stringify({
      type: "event_msg",
      payload: { type: "token_count", rate_limits: limits },
    });

  it("are read from the newest row that names them", () => {
    const text = [
      row({ primary: { used_percent: 1, window_minutes: 300 } }),
      row({
        primary: {
          used_percent: 42.5,
          window_minutes: 300,
          resets_at: Math.floor(now / 1000) + 60,
        },
        secondary: { used_percent: 140, window_minutes: 10_080 },
      }),
      row(null),
      "cut off",
    ].join("\n");
    expect(windowsIn(text, now)).toEqual([
      {
        name: "5 hours",
        used: 0.425,
        minutes: 300,
        resetsAt: new Date((Math.floor(now / 1000) + 60) * 1000).toISOString(),
      },
      { name: "Week", used: 1, minutes: 10_080 },
    ]);
  });

  it("are none when the record says something else", () => {
    expect(windowsIn(row({ primary: { used_percent: "9" } }))).toEqual([]);
    expect(windowsIn('{"rate_limits"')).toEqual([]);
  });

  it("come from the home of the run", async () => {
    const home = await mkdtemp(join(tmpdir(), "home-"));
    try {
      expect(await planWindows(home)).toEqual([]);
      await mkdir(join(home, ".codex/sessions/2026"), { recursive: true });
      await writeFile(
        join(home, ".codex/sessions/2026/a.jsonl"),
        row({ primary: { used_percent: 9, window_minutes: 300 } }),
      );
      expect(await planWindows(home)).toEqual([
        { name: "5 hours", used: 0.09, minutes: 300 },
      ]);
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  });
});

describe("a run", () => {
  let programs: string;
  let w: World;
  beforeAll(async () => {
    programs = await buildServer();
  }, 120_000 * slow);
  afterEach(() => w.close());
  afterAll(() => rm(programs, { recursive: true, force: true }));

  const works = () => w.record().filter((line) => line.startsWith("works "));
  const to = (provider: string, model: string) =>
    w.onJob("hand-off", { choice: { provider, model } });

  it(
    "goes on in the same chat with another model of its tool",
    async () => {
      w = await createWorld(programs);
      const runner = w.startRunner({ agent: "moves" });
      await until(() => works().length === 1 && w.job().worksOn);
      await to("claude", "opus");
      await until(() => w.job().moves?.length === 1);
      expect(w.record()).toContain("changed to opus");
      expect(w.record()).toContain("told Go on with your work");
      expect(works()).toHaveLength(1);
      expect(w.job()).toMatchObject({
        delivery: 1,
        worksOn: { provider: "claude", model: "opus" },
        moves: [{ why: "by_hand", keptConversation: true }],
      });
      // Then another tool, from what this one writes down.
      await to("codex", "gpt");
      await until(() => handedIn(w));
      await runner.close();
      expect(works()[1]).toBe("works codex/gpt");
      expect(w.record()).toContain("read the handover");
      expect(w.job()).toMatchObject({ delivery: 2, crashes: 0 });
      expect(w.reports()[0]).toMatchObject({
        why: "moved",
        handover: "Done: the first half.",
      });
      // What the first one made is still there.
      const files = w.files(`job/${w.job().id}`);
      expect(files).toEqual(["a.txt", "claude.txt", "codex.txt"]);
      const models = w.costs().map((one: CostLine) => one.model);
      expect(models.sort()).toEqual(["gpt", "opus", "sonnet"]);
    },
    60_000 * slow,
  );

  it(
    "goes to the next tool when its plan is used up",
    async () => {
      w = await createWorld(programs);
      const runner = w.startRunner({ agent: "used up" });
      await until(() => handedIn(w));
      await runner.close();
      expect(works()).toEqual(["works claude/sonnet", "works codex/gpt"]);
      expect(w.job()).toMatchObject({
        crashes: 0,
        moves: [{ why: "plan_used_up", to: { provider: "codex" } }],
      });
      expect(w.reports()[0]?.handover).toContain("step 3 (worked)");
    },
    60_000 * slow,
  );

  it(
    "moves all the same when the runner is killed while it does",
    async () => {
      w = await createWorld(programs);
      const first = w.startRunner({ agent: "moves", killAt: "saved 1" });
      await until(() => works().length === 1 && w.job().worksOn);
      await to("codex", "gpt");
      await first.ended;
      const second = w.startRunner({ agent: "moves" });
      await until(() => handedIn(w));
      await second.close();
      expect(works().at(-1)).toBe("works codex/gpt");
      expect(w.job().moves).toHaveLength(1);
      expect(w.files(`job/${w.job().id}`)).toContain("claude.txt");
    },
    60_000 * slow,
  );
});
