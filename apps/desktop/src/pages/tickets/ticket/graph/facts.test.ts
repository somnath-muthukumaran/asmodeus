import type { Task } from "@asmodeus/contracts";
import { describe, expect, it } from "vitest";
import { ticket } from "../../testing.ts";
import { run, task } from "../testing.ts";
import { boxOf, linesOf, planOf, stateOf, stepsOf, whyNot } from "./facts.ts";

const named = (n: number, title: string, part: Partial<Task> = {}) =>
  task(n, { title, ...part });

describe("why a task waits", () => {
  const first = named(1, "Ledger", { state: "working", files: ["src/a.ts"] });

  it("names what comes before it", () => {
    const next = named(2, "Refunds", { dependsOnIds: ["k1"] });
    expect(whyNot(next, [first, next], false)).toBe("Waits for Ledger");
    const done = { ...first, state: "done" as const };
    expect(whyNot(next, [done, next], false)).toBeUndefined();
  });

  it("says that both change one file, and names it with technical details", () => {
    const next = named(2, "Refunds", {
      dependsOnIds: ["k1"],
      files: ["src/a.ts", "src/b.ts"],
    });
    expect(whyNot(next, [first, next], false)).toBe(
      "Waits for Ledger, because both change the same file",
    );
    expect(whyNot(next, [first, next], true)).toBe(
      "Waits for Ledger, because both change src/a.ts",
    );
    const third = named(3, "Mails", { state: "working" });
    const both = { ...next, dependsOnIds: ["k1", "k3"] };
    expect(whyNot(both, [first, both, third], false)).toBe(
      "Waits for Ledger and Mails. It changes the same file as Ledger",
    );
  });

  it("also holds a task that does not name the other", () => {
    const next = named(2, "Refunds", { files: ["src/"] });
    expect(whyNot(next, [first, next], false)).toBe(
      "Runs after Ledger, because both change the same file",
    );
    const beside = { ...next, repositoryId: "repo2" };
    expect(whyNot(beside, [first, beside], false)).toBeUndefined();
    const like = { ...next, files: ["src/a.tsx"] };
    expect(whyNot(like, [first, like], false)).toBeUndefined();
  });
});

describe("the state of a task", () => {
  const look = (
    one: Task,
    runs = [run("j1", { taskId: "k1" })],
    of = ticket(1),
  ) => stateOf(one, of, runs, [one], false);
  const old = [
    { kind: "out_of_date" as const, reason: "Changed", clearedBy: {} },
  ];

  it("is in words, with a tone", () => {
    expect(look(task(1, { state: "working" }))).toMatchObject({ tone: "good" });
    expect(look(task(1, { state: "stuck" }))).toMatchObject({ tone: "bad" });
    expect(look(task(1, { state: "waiting" }))).toMatchObject({ tone: "warn" });
    expect(look(task(1, { state: "done" })).tone).toBe("good");
    expect(look(task(1, { state: "done", flags: old }))).toEqual({
      tone: "warn",
      word: "Done, out of date",
    });
    expect(look(task(1))).toMatchObject({ tone: "neutral" });
  });

  it("is paused with its ticket or its run", () => {
    const paused = { tone: "warn", word: "Paused" };
    const working = task(1, { state: "working" });
    expect(
      look(working, [run("j1", { taskId: "k1", state: "paused" })]),
    ).toEqual(paused);
    const held = ticket(1, {
      flags: [{ kind: "paused", reason: "", clearedBy: {} }],
    });
    expect(look(working, [], held)).toEqual(paused);
    expect(look(task(1, { state: "done" }), [], held).tone).toBe("good");
  });
});

describe("the steps", () => {
  it("put a task after all that it waits for", () => {
    const all = [
      task(4, { dependsOnIds: ["k1", "k3"] }),
      task(1),
      task(3, { dependsOnIds: ["k1"] }),
      task(2, { dependsOnIds: ["another part"] }),
    ];
    expect(stepsOf(all).map((s) => s.map((t) => t.id))).toEqual([
      ["k1", "k2"],
      ["k3"],
      ["k4"],
    ]);
  });

  it("end even when tasks wait for each other", () => {
    const all = [
      task(1, { dependsOnIds: ["k2"] }),
      task(2, { dependsOnIds: ["k1"] }),
    ];
    expect(stepsOf(all).flat()).toHaveLength(2);
  });

  it("leave out what an older plan had", () => {
    const all = [task(1, { state: "stopped" }), task(2)];
    expect(planOf(ticket(1), all)).toHaveLength(1);
    expect(planOf(ticket(1, { state: "cancelled" }), all)).toHaveLength(2);
  });

  it("break the line at a stuck task", () => {
    const all = [
      task(1, { state: "stuck" }),
      task(2, { dependsOnIds: ["k1"] }),
      task(3, { dependsOnIds: ["k2"] }),
    ];
    expect(linesOf(all).map((line) => line.bad)).toEqual([true, false]);
  });

  it("name a task in short with technical details", () => {
    const box = boxOf(task(3), { tone: "neutral", word: "Not started" }, true);
    expect(box).toMatchObject({ name: "GA-1-BE.T3", code: "T3", idle: true });
    expect(
      boxOf(task(3), { tone: "neutral", word: "Not started" }, false).name,
    ).toBe("Backend 3");
  });
});
