import { describe, expect, it } from "vitest";
import { idea, release, ticket } from "../testing.ts";
import {
  type FlagContext,
  flagsOf,
  linkedOf,
  nextOf,
  partsOf,
  repositoriesOf,
  summaryOf,
} from "./facts.ts";
import { decision, run, task } from "./testing.ts";

const none: FlagContext = {
  tickets: [],
  release: undefined,
  idea: undefined,
  mine: [],
  cards: [],
  runs: [],
  decisionIds: [],
  maySteer: true,
};
const flag = (
  kind: "paused" | "late" | "stuck" | "out_of_date",
  reason: string,
  decisionId?: string,
) => ({ kind, reason, clearedBy: decisionId ? { decisionId } : {} });
const one = (flags: ReturnType<typeof flag>[], context = none) =>
  flagsOf(ticket(1, { flags }), context)[0];

describe("flags", () => {
  it("says that an agent is stuck, once", () => {
    const runs = [run("j1", { state: "stuck", decisionId: "c1" })];
    const context = { ...none, runs, cards: [decision("c1")] };
    expect(one([], context)).toMatchObject({
      word: expect.stringMatching(/^Stuck: /),
      to: { card: "c1" },
    });
    expect(one([], { ...none, runs })).toMatchObject({
      word: "Stuck",
      to: { tab: "overview" },
    });
    const flags = [flag("stuck", "Budget reached")];
    expect(flagsOf(ticket(1, { flags }), context)).toHaveLength(1);
  });

  it("counts what the person may decide and leads to the oldest card", () => {
    const found = flagsOf(ticket(1), {
      ...none,
      mine: [decision("c1"), decision("c2")],
    });
    expect(found[0]).toMatchObject({
      word: "Needs you · 2",
      to: { card: "c1" },
    });
  });

  it("says why a ticket is stuck and leads to the card", () => {
    const found = one([flag("stuck", "Budget reached", "c1")], {
      ...none,
      decisionIds: ["c1"],
    });
    expect(found).toMatchObject({
      word: "Stuck: budget reached",
      to: { card: "c1" },
    });
    expect(one([flag("stuck", "No tests")])?.to).toEqual({ tab: "overview" });
  });

  it("leads to the idea when the card is there", () => {
    const found = one([flag("stuck", "Budget reached", "other")], {
      ...none,
      idea: idea(7),
    });
    expect(found?.to).toEqual({ page: "/ideas/IDEA-7" });
  });

  it("leads from paused to Continue, or to the overview", () => {
    expect(one([flag("paused", "Paused")])).toMatchObject({
      word: "Paused",
      to: { resume: true },
    });
    const viewer = one([flag("paused", "Waits")], {
      ...none,
      maySteer: false,
    });
    expect(viewer).toMatchObject({
      word: "Paused: waits",
      to: { tab: "overview" },
    });
  });

  it("leads from late to the release", () => {
    const found = one([flag("late", "Planned for 9 March")], {
      ...none,
      release: release(1),
    });
    expect(found).toMatchObject({
      word: "Late: planned for 9 March",
      to: { page: "/releases/GA-R1" },
    });
  });

  it("leads from out of date to the documents", () => {
    expect(one([flag("out_of_date", "The plan changed")])).toMatchObject({
      word: "Out of date: the plan changed",
      to: { tab: "documents" },
    });
  });

  it("names the screens and the tickets that are waited for", () => {
    const found = flagsOf(
      ticket(1, {
        state: "waiting_for_screens",
        covers: { points: [], screenIds: ["s1", "s2"] },
        needsIds: ["t2"],
      }),
      { ...none, idea: idea(7), tickets: [ticket(2)] },
    );
    expect(found.map((f) => [f.word, f.to])).toEqual([
      ["Waits for 2 screens to be signed", { page: "/ideas/IDEA-7" }],
      ["Waits for GA-2, which is not in main", { page: "/tickets/GA-2" }],
    ]);
  });

  it("has nothing left to clear on a released ticket", () => {
    const released = ticket(1, {
      state: "released",
      flags: [flag("late", "Late")],
    });
    expect(flagsOf(released, none)).toEqual([]);
  });
});

it("says why a part waits, from its tasks", () => {
  const [part] = partsOf(
    [{ part: "BE", state: "waiting", done: 0, tasks: 2 }],
    [],
    [task(3), task(4, { dependsOnIds: ["k3"] })],
    false,
  );
  expect(part?.waits).toBe("Backend 4 waits for Backend 3.");
});

it("says a part is paused when all its runs are", () => {
  const [part] = partsOf(
    [{ part: "BE", state: "working", done: 0, tasks: 2 }],
    [run("j1", { state: "paused" })],
    [],
    false,
  );
  expect(part?.flag.word).toBe("Paused");
});

it("sums up from facts, also while code changes and with no plan", () => {
  const nothing = {
    parts: [],
    runs: [],
    tickets: [],
    release: undefined,
    checks: undefined,
  };
  expect(summaryOf(ticket(1, { state: "ready_for_plan" }), nothing)).toEqual([
    "It waits for a ticket plan.",
    "There is no plan yet.",
  ]);
  expect(
    summaryOf(ticket(1, { state: "in_review" }), {
      ...nothing,
      runs: [run("j1")],
    }),
  ).toContain("The code is still changing.");
  expect(summaryOf(ticket(1, { state: "cancelled" }), nothing)).toEqual([
    "It was cancelled. The branch is kept.",
  ]);
  expect(
    summaryOf(ticket(1, { state: "waiting_for_screens" }), nothing)[0],
  ).toContain("Agents build a screen only after it is signed");
});

it("counts the merged repositories", () => {
  const repo = (repositoryId: string, merged: boolean) => ({
    repositoryId,
    merged,
    branch: "b",
  });
  const found = repositoriesOf(
    ticket(1, {
      repositories: [repo("a", true), repo("b", true), repo("c", false)],
    }),
    [run("j1", { repositoryId: "c", state: "stuck" })],
    [{ id: "c", name: "orchard" }],
  );
  expect(found.all.map((r) => r.name)).toEqual([
    "Repository 1",
    "Repository 2",
    "orchard",
  ]);
  expect(found.merged).toBe("2 of 3 merged");
  expect(found.all.map((r) => r.state.word)).toEqual([
    "Merged",
    "Merged",
    "Stuck",
  ]);
});

it("says how far each repository is before the first is merged", () => {
  const repo = (repositoryId: string, commit?: string) => ({
    repositoryId,
    merged: false,
    branch: "b",
    ...(commit ? { commit } : {}),
  });
  const found = repositoriesOf(
    ticket(1, { repositories: [repo("a", "c1"), repo("b", "only tests")] }),
    [],
    [],
    [
      task(1, { repositoryId: "a", state: "done" }),
      task(2, { repositoryId: "a", state: "stopped" }),
      task(3, { repositoryId: "b", state: "not_started" }),
    ],
    ["b"],
  );
  expect(found.merged).toBe(
    "2 repositories. They go into main one after the other",
  );
  expect(
    found.all.map((r) => [r.state.word, r.done, r.tasks, r.closed]),
  ).toEqual([
    ["Built", 1, 1, false],
    ["Not built yet", 0, 1, true],
  ]);
});

it("names the roles that accept, and nobody else when alone", () => {
  const next = (alone: boolean) =>
    nextOf(ticket(1, { state: "in_test" }), {
      alone,
      accept: ["qa", "developer"],
    })[0];
  expect(next(false)).toBe(
    "If it has to be tried, QA and Developer accept it.",
  );
  expect(next(true)).toBe("If it has to be tried, you try it and accept it.");
});

it("links tickets of other apps and leaves out what cannot be found", () => {
  const all = [
    ticket(1, { needsIds: ["t2", "gone"], links: ["t3"] }),
    ticket(2, { appId: "a2" }),
    ticket(3),
    ticket(4, { needsIds: ["t1"] }),
  ];
  const found = linkedOf(all[0] as (typeof all)[number], all, () => undefined);
  expect(
    found.map((app) => [
      app.here,
      app.links.map((l) => `${l.relation} ${l.ticket.number}`),
    ]),
  ).toEqual([
    [true, ["blocks GA-4", "relates to GA-3"]],
    [false, ["blocked by GA-2"]],
  ]);
});
