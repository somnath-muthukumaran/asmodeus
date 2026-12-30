import type { Idea } from "@asmodeus/contracts";
import { describe, expect, it } from "vitest";
import {
  card,
  idea as inBuild,
  people,
  release,
  ticket,
  today,
} from "../tickets/testing.ts";
import { type Data, groupsOf, isOff, itemsOf, sorted } from "./rows.ts";

const idea = (n: number, part: Partial<Idea> = {}): Idea => ({
  ...inBuild(n),
  ...part,
});
const items = (part: Partial<Data>, alone = false) =>
  itemsOf(
    { ideas: [], progress: [], cards: [], people, ...part },
    { me: "p1", now: today, alone },
  );
const line = (part: Partial<Data>, alone = false) =>
  items(part, alone)[0]?.line;
const waits = (kind: "what" | "look", who: string[]) => {
  const one = card("c", "i1", who);
  return { ...one, decision: { ...one.decision, kind } };
};
const flag = (kind: "stuck" | "paused", reason = "") => ({
  kind,
  reason,
  clearedBy: {},
});

describe("what the card of an idea says", () => {
  const shaping = idea(1, { state: "requirements" });

  it("names first what waits for the reader", () => {
    const cards = [waits("what", ["p1", "p2"])];
    const [item] = items({
      ideas: [{ ...shaping, flags: [flag("paused")] }],
      cards,
    });
    expect(item?.line).toEqual({
      text: "Needs you: What",
      waiting: true,
    });
    expect(item?.more).toEqual(["Paused"]);
    expect(item?.needs).toBe(1);
  });

  it("names who else it waits for, and for what", () => {
    expect(
      line({ ideas: [shaping], cards: [waits("look", ["p2"])] })?.text,
    ).toBe("Waiting for Kim Sand: look");
  });

  it("says that agents work, that it is stuck, or its stage", () => {
    const progress = [{ ideaId: "i1", yeses: 1, gates: 3, working: 2 }];
    expect(line({ ideas: [shaping], progress })).toEqual({
      text: "2 agents working",
      busy: true,
    });
    expect(
      line({ ideas: [{ ...shaping, flags: [flag("stuck", "No answer")] }] }),
    ).toEqual({ text: "Stuck: no answer", stopped: true });
    expect(line({ ideas: [shaping] })?.text).toBe("Requirements");
  });

  it("says who had a new idea, and not when working alone", () => {
    const ideas = [
      idea(1, {
        state: "new",
        ownerId: "p2",
        createdAt: "2026-03-01T12:00:00Z",
      }),
    ];
    expect(line({ ideas })?.text).toBe("New idea · Kim Sand · 1 Mar");
    expect(line({ ideas }, true)?.text).toBe("New idea · 1 Mar");
  });
});

describe("the tickets of an idea", () => {
  const of = (state: Idea["state"], part: Partial<Data>) =>
    items({ ideas: [idea(1, { state })], ...part })[0]?.tickets;
  const three = [1, 2, 3].map((n) => ticket(n, { ideaId: "i1" }));

  it("are proposed until the split has its yes", () => {
    expect(of("split", { tickets: three })).toBe("3 proposed");
    expect(of("in_build", { tickets: three })).toBe("3 tickets");
    expect(of("in_build", { tickets: [] })).toBeUndefined();
    expect(of("in_build", {})).toBeUndefined();
  });

  it("say in which release they are", () => {
    const releases = [
      release(1),
      release(2, { state: "released", date: "2026-03-04" }),
    ];
    const [a, b, c] = three.map((t) => ({ ...t, releaseId: "r1" }));
    if (!a || !b || !c) throw new Error();
    expect(of("in_build", { tickets: [a, b, c], releases })).toBe(
      "3 tickets · GA-R1",
    );
    expect(
      of("in_build", {
        tickets: [a, b, ticket(3, { ideaId: "i1" })],
        releases,
      }),
    ).toBe("3 tickets · 2 in GA-R1");
    expect(of("done", { tickets: [{ ...a, releaseId: "r2" }], releases })).toBe(
      "1 ticket · released 4 Mar",
    );
    expect(
      of("in_build", { tickets: [a, { ...b, state: "cancelled" }], releases }),
    ).toBe("1 ticket · GA-R1");
  });
});

describe("the groups", () => {
  const all = items({
    ideas: [
      idea(1, { horizon: "later", goal: "Reliability" }),
      idea(2, { horizon: "now", ownerId: "p2" }),
      idea(3),
      idea(10, { horizon: "now", goal: "Growth" }),
      idea(4, { horizon: "now", state: "declined" }),
      idea(5, { state: "archived" }),
    ],
    cards: [card("c", "i10")],
  });
  const open = sorted(all.filter((item) => !isOff(item)));
  const shown = (by: Parameters<typeof groupsOf>[1]) =>
    groupsOf(open, by).map((g) => [
      g.title,
      g.items.map((item) => item.idea.number),
    ]);

  it("follow the horizon, the goal, the owner or nothing", () => {
    expect(shown("horizon")).toEqual([
      ["Now", ["IDEA-10", "IDEA-2"]],
      ["Later", ["IDEA-1", "IDEA-3"]],
    ]);
    expect(shown("goal")).toEqual([
      ["Growth", ["IDEA-10"]],
      ["Reliability", ["IDEA-1"]],
      ["No goal yet", ["IDEA-2", "IDEA-3"]],
    ]);
    expect(shown("owner")).toEqual([
      ["Kim Sand", ["IDEA-2"]],
      ["Robin Vale", ["IDEA-10", "IDEA-1", "IDEA-3"]],
    ]);
    expect(shown("none")).toEqual([
      [undefined, ["IDEA-10", "IDEA-1", "IDEA-2", "IDEA-3"]],
    ]);
  });

  it("say how many wait for the reader", () => {
    expect(groupsOf(open, "horizon")[0]).toMatchObject({
      line: "2 ideas · Being worked on this quarter",
      flags: [{ word: "1 needs you" }],
    });
  });

  it("leave out what is archived, and keep apart what is declined", () => {
    expect(all.filter(isOff).map((item) => item.idea.number)).toEqual([
      "IDEA-4",
    ]);
  });
});
