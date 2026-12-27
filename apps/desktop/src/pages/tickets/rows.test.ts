import { describe, expect, it } from "vitest";
import { type Data, groupsOf, itemsOf, noParts, sorted } from "./rows.ts";
import { card, idea, people, release, ticket, today } from "./testing.ts";

const data = (part: Partial<Data>): Data => ({
  tickets: [],
  progress: [],
  cards: [],
  people,
  releases: [],
  ideas: [],
  ...part,
});

const context = (all: ReturnType<typeof itemsOf>) => ({
  today,
  all,
  cut: false,
  costs: true,
});

describe("what a ticket says", () => {
  const stuck = ticket(1, {
    needsIds: ["t2"],
    flags: [
      { kind: "out_of_date", reason: "", clearedBy: {} },
      { kind: "paused", reason: "", clearedBy: {} },
      { kind: "late", reason: "", clearedBy: {} },
      { kind: "stuck", reason: "Budget reached", clearedBy: {} },
    ],
  });

  it("has its flags with what waits for the reader first", () => {
    const [item] = itemsOf(
      data({
        tickets: [stuck, ticket(2)],
        cards: [card("c", "t1"), card("d", "t1")],
      }),
      "p1",
    );
    expect(item?.flags.map((f) => f.word)).toEqual([
      "Needs you · 2",
      "Stuck: budget reached",
      "Late",
      "Paused",
      "Out of date",
      "Waits for GA-2",
    ]);
    expect(item?.line).toEqual({
      text: "Needs you: Plan and price",
      waiting: true,
    });
    expect(item?.more).toHaveLength(5);
  });

  it("says where it stands in one line", () => {
    const line = (part: Partial<Data>) =>
      itemsOf(data(part), "p1")[0]?.line.text;
    const working = [{ ticketId: "t1", parts: [], working: 3 }];
    expect(line({ tickets: [ticket(1)], progress: working })).toBe(
      "3 agents working",
    );
    expect(line({ tickets: [stuck] })).toBe("Stuck: budget reached");
    expect(
      line({ tickets: [ticket(1, { needsIds: ["t2"] }), ticket(2)] }),
    ).toBe("Waits for GA-2");
    expect(
      line({ tickets: [ticket(1)], cards: [card("c", "t1", ["p2"])] }),
    ).toBe("Waits for Kim Sand");
    expect(line({ tickets: [ticket(1, { state: "ready_for_plan" })] })).toBe(
      "Waiting for a ticket plan",
    );
  });

  it("names the parts a plan proposes", () => {
    const [item] = itemsOf(
      data({
        tickets: [ticket(1, { state: "dev_plan", parts: ["BE", "QA"] })],
      }),
      "p1",
    );
    if (!item) throw new Error("No ticket");
    expect(noParts(item, false)).toBe("Plan proposes Backend and Testing");
    expect(noParts(item, true)).toBe("Plan proposes BE and QA");
  });

  it("orders by what waits, then by number as a number", () => {
    const items = itemsOf(
      data({
        tickets: [ticket(10), ticket(9), ticket(31)],
        cards: [card("c", "t31")],
      }),
      "p1",
    );
    expect(sorted(items).map((i) => i.ticket.number)).toEqual([
      "GA-31",
      "GA-9",
      "GA-10",
    ]);
  });
});

describe("release groups", () => {
  const tickets = [
    ticket(1, { releaseId: "r1", ideaId: "i7", spend: 2, limit: 10 }),
    ticket(2, { releaseId: "r1", limit: 5 }),
    ticket(3, { releaseId: "r2" }),
    ticket(4, { releaseId: "r3" }),
    ticket(5),
  ];
  const all = itemsOf(
    data({
      tickets,
      ideas: [idea(7)],
      releases: [
        release(1, { date: "2026-03-08" }),
        release(2, { date: "2026-03-20" }),
        release(3, { date: "2026-02-01", state: "released" }),
      ],
    }),
    "p1",
  );

  it("come by date, then what has none, then the released, folded", () => {
    const groups = groupsOf(all, "release", context(all));
    expect(groups.map((g) => [g.title, g.line, g.folded])).toEqual([
      ["GA-R1 · Release 1", "was planned for 8 Mar · 2 tickets", undefined],
      ["GA-R2 · Release 2", "planned for 20 Mar · 1 ticket", undefined],
      ["No release yet", "1 ticket", undefined],
      ["GA-R3 · Release 3", "released · 1 ticket", true],
    ]);
    const [first, second] = groups;
    expect(first?.flags.map((f) => f.word)).toEqual(["2 days late"]);
    expect(first?.spent).toEqual({ usd: 2, limit: 15, atLeast: false });
    expect(first?.note).toBe("From IDEA-7 Idea 7, plus direct fixes");
    expect(second?.flags).toEqual([]);
    expect(second?.spent).toBeUndefined();
  });

  it("never make a sum look complete when a price is not known", () => {
    const some = itemsOf(
      data({
        tickets: [
          ticket(1, { releaseId: "r1", spend: 2, limit: 10 }),
          ticket(2, { releaseId: "r1", priceNotKnown: true }),
          ticket(3, { releaseId: "r2", limit: 10, priceNotKnown: true }),
        ],
        releases: [release(1), release(2)],
      }),
      "p1",
    );
    const [first, second] = groupsOf(some, "release", context(some));
    expect(first?.spent).toEqual({ usd: 2, limit: 10, atLeast: true });
    expect(second?.spent).toBeUndefined();
    expect(second?.line).toBe("1 ticket · price not known");
  });

  it("say on a group how many tickets wait for the reader", () => {
    const some = itemsOf(
      data({
        tickets: [ticket(1), ticket(2), ticket(3)],
        cards: [card("a", "t1"), card("b", "t1"), card("c", "t2")],
      }),
      "p1",
    );
    const [group] = groupsOf(some, "owner", context(some));
    expect(group?.flags).toEqual([{ tone: "you", word: "2 need you" }]);
  });

  it("show no money without the right, or when some are left out", () => {
    for (const part of [{ costs: false }, { cut: true }]) {
      const [first] = groupsOf(all, "release", { ...context(all), ...part });
      expect(first?.spent).toBeUndefined();
    }
  });
});
