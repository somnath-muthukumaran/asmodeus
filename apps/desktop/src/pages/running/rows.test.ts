import { describe, expect, it } from "vitest";
import { people } from "../tickets/testing.ts";
import { run } from "../tickets/ticket/testing.ts";
import {
  agentOf,
  clock,
  countLine,
  doingText,
  duration,
  elsewhereText,
  groupsOf,
  hourSpend,
  isMine,
  matches,
  modelName,
  statusOf,
  timeOf,
  whose,
} from "./rows.ts";

const now = new Date("2026-03-09T12:00:00Z");
const ago = (minutes: number) =>
  new Date(now.getTime() - minutes * 60_000).toISOString();

const runs = [
  run("a", { state: "working" }),
  run("b", { state: "stuck", itemId: "t2", number: "GA-2", part: "FE" }),
  run("c", { state: "waiting_to_start", stage: "plan" }),
  run("d", { state: "finished" }),
  run("e", { state: "with_person" }),
  run("f", { state: "stopped" }),
];

describe("groups", () => {
  it("are four by status, also when empty", () => {
    const groups = groupsOf(runs, "status");
    expect(groups.map((g) => [g.title, g.line])).toEqual([
      ["Needs attention", "2"],
      ["Working", "1"],
      ["Waiting to start", "1"],
      ["Finished or stopped, last hour", "2"],
    ]);
    expect(groupsOf([], "status").map((g) => g.empty)).toEqual([
      "Nothing is stuck or paused.",
      "No agent is working right now.",
      "Nothing is waiting.",
      "Nothing finished in the last hour.",
    ]);
  });

  it("are one for each ticket, what needs a person first", () => {
    expect(groupsOf(runs, "ticket").map((g) => [g.title, g.line])).toEqual([
      ["GA-2 · Ticket 1", "1"],
      ["GA-1 · Ticket 1", "5"],
    ]);
    expect(groupsOf([], "ticket")).toEqual([]);
  });

  it("are one for each kind of agent", () => {
    expect(groupsOf(runs, "agent").map((g) => g.title)).toEqual([
      "Frontend builder",
      "Backend builder",
      "Planner",
    ]);
  });
});

describe("words", () => {
  it("gives each kind of agent its letters", () => {
    const of = (part: Parameters<typeof run>[1]) => {
      const agent = agentOf(run("a", part));
      return `${agent.letters} ${agent.colour}`;
    };
    expect(of({ stage: "plan" })).toBe("PL olive");
    expect(of({ part: "BE" })).toBe("BE blue");
    expect(of({ part: "FE" })).toBe("FE green");
    expect(of({ part: "QA" })).toBe("QA amber");
    expect(of({ stage: "prd" })).toBe("PR violet");
    expect(of({ stage: "screens" })).toBe("DS grey");
    expect(of({ stage: "review" })).toBe("RE grey");
  });

  it("counts the runs in one line", () => {
    expect(countLine([], 0)).toBe("0 working");
    expect(countLine(runs, 2)).toBe(
      "1 working · 1 stuck · 1 with a person · 1 to start · 2 in other apps",
    );
  });

  it("finds by task, number, title, agent, provider and model", () => {
    const one = run("a", { provider: "claude", model: "claude-sonnet-5-5" });
    for (const words of [
      "backend 3",
      "BE.T3",
      "ga-1",
      "ga1",
      "ticket 1",
      "builder",
      "claude code",
      "sonnet 5.5",
      " ",
    ]) {
      expect(matches(one, words), words).toBe(true);
    }
    expect(matches(one, "codex")).toBe(false);
  });

  it("reads a model plainly, and in full with technical details", () => {
    expect(modelName("claude-sonnet-5-5", false)).toBe("Sonnet 5.5");
    expect(modelName("claude-haiku-4-5-20251001[1m]", false)).toBe("Haiku 4.5");
    expect(modelName("anthropic/claude-opus-5", false)).toBe("Opus 5");
    expect(modelName("gpt-5", false)).toBe("GPT-5");
    expect(modelName("go/flash", false)).toBe("flash");
    expect(modelName("go/flash", true)).toBe("go/flash");
  });

  it("counts a run as mine when it is on my computer or with me", () => {
    expect(isMine(run("a", { personId: "p1" }), "p1")).toBe(true);
    expect(isMine(run("a", { personId: "p2" }), "p1")).toBe(false);
    expect(isMine(run("a"), "p1")).toBe(false);
  });

  it("names whose computer has it", () => {
    expect(whose(run("a"), "p1", people)).toBeUndefined();
    expect(whose(run("a", { personId: "p1" }), "p1", people)).toBe(
      "This computer",
    );
    expect(whose(run("a", { personId: "p2" }), "p1", people)).toBe(
      "Kim's computer",
    );
  });

  it("says what goes on or why not", () => {
    const of = (part: Parameters<typeof run>[1]) =>
      statusOf(run("a", part), "p1", people, now, false);
    expect(of({ doing: "Writing" })).toEqual({
      word: "Writing",
      tone: "quiet",
      busy: true,
    });
    expect(of({ state: "stuck", because: "Its budget is used up" })).toEqual({
      word: "Stuck: its budget is used up",
      tone: "bad",
    });
    expect(of({ state: "waiting", because: "A question" }).tone).toBe("warn");
    expect(of({ state: "paused" }).word).toBe("Paused");
    expect(of({ state: "waiting_to_start" }).word).toBe("Waiting to start");
    expect(of({ state: "stopped", because: "It was stopped." }).word).toBe(
      "It was stopped.",
    );
    const hand = {
      personId: "p1",
      since: ago(5),
      where: "terminal" as const,
      state: "open" as const,
      files: [{ path: "a", change: "added" as const }],
    };
    expect(of({ state: "with_person", byHand: hand as never }).word).toBe(
      `With you since ${clock(ago(5), now)} · 1 file changed`,
    );
    expect(
      of({
        state: "with_person",
        byHand: { ...hand, personId: "p2", files: [] } as never,
      }).word,
    ).toBe(`With Kim since ${clock(ago(5), now)}`);
  });

  it("gives the time by state", () => {
    const of = (state: "working" | "stuck" | "finished", minutes: number) =>
      timeOf(run("a", { state, since: ago(minutes) }), now);
    expect(of("working", 32)).toBe("32 min");
    expect(of("stuck", 22)).toBe("for 22 min");
    expect(of("finished", 12)).toBe("12 min ago");
    expect(duration(ago(0), now)).toBe("under 1 min");
    expect(duration(ago(180), now)).toBe("3 h");
    expect(duration(ago(2000), now)).toBe("1 day");
  });

  it("never shows an unknown price as 0", () => {
    expect(hourSpend({ usd: 5.9, priceNotKnown: false }, "/h")).toBe("$5.90/h");
    expect(hourSpend({ usd: 5.9, priceNotKnown: true }, "/h")).toBe(
      "$5.90/h, more not known",
    );
    expect(hourSpend({ priceNotKnown: true }, "/h")).toBe("price not known");
    expect(hourSpend({ priceNotKnown: false })).toBeUndefined();
  });

  it("says where else agents are", () => {
    expect(elsewhereText(1)).toMatch(/^1 agent is in your other apps/);
    expect(elsewhereText(2)).toMatch(/^2 agents are in your other apps/);
  });
});

describe("what a run does", () => {
  it.each([
    ["Runs npm ci", "Running a command"],
    ["Changes src/a.ts", "Changing a file"],
    ["Writing the change", "Writing the change"],
    ["Thinks", "Thinks"],
  ])("says %s in plain words", (doing, plain) => {
    expect(doingText(doing, false)).toBe(plain);
    expect(doingText(doing, true)).toBe(doing);
  });

  it("is not found by a path or a command that is not shown", () => {
    const one = run("a", { doing: "Changes src/secret-name.ts" });
    expect(matches(one, "secret-name")).toBe(false);
  });
});
