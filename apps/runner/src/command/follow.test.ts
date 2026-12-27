import type { Decision, StageRun, Ticket } from "@asmodeus/contracts";
import { expect, it } from "vitest";
import {
  cardsOf,
  costText,
  estimateText,
  follow,
  sameAs,
  seenIn,
} from "./follow.ts";

const card = (id: string, itemId: string, commit = "c1") =>
  ({
    id,
    itemId,
    state: "waiting",
    versions: [],
    commits: [{ repositoryId: "r", commit }],
  }) as unknown as Decision;
const ticket = (id: string, ideaId?: string, state = "in_dev") =>
  ({ id, ideaId, state, number: `WEB-${id}`, title: "A fix" }) as Ticket;

function engine(now: {
  tickets: Ticket[];
  cards: Decision[];
  runs?: Partial<StageRun>[];
  working?: number;
}) {
  return {
    working: () => now.working ?? 0,
    async ask<T>(path: string): Promise<T> {
      if (path === "/tickets") return now.tickets as T;
      if (path.startsWith("/decisions?")) {
        const id = new URLSearchParams(path.split("?")[1]).get("itemId");
        return now.cards.filter((c) => c.itemId === id) as T;
      }
      return (now.runs ?? []) as T;
    },
  };
}
const signal = new AbortController().signal;

it("finds the cards of an idea and of its tickets, and no others", async () => {
  const all = engine({
    tickets: [ticket("1", "i"), ticket("2")],
    cards: [card("a", "i"), card("b", "1"), card("c", "2")],
  });
  const found = await cardsOf(all, { kind: "idea", id: "i" });
  expect(found.map((c) => c.id)).toEqual(["a", "b"]);
});

it("stops when a person is needed, but not while something still works", async () => {
  const now = {
    tickets: [ticket("1")],
    cards: [card("a", "1")],
    runs: [
      { id: "s", stage: "build", state: "running", attempt: 2 } as StageRun,
    ],
    working: 1,
  };
  const said: string[] = [];
  let over = false;
  const wait = follow(
    engine(now),
    { kind: "ticket", id: "1" },
    (text) => said.push(text),
    { signal, every: 5 },
  ).finally(() => {
    over = true;
  });
  await new Promise((done) => setTimeout(done, 60));
  expect(over).toBe(false);
  now.working = 0;
  expect(await wait).toBe("person");
  // Each change is said once.
  expect(said).toEqual(["WEB-1 A fix: Build, try 2, works"]);
});

it("ends when every ticket is in main", async () => {
  const all = engine({
    tickets: [ticket("1", "i", "ready_to_release")],
    cards: [],
  });
  const item = { kind: "idea", id: "i" } as const;
  expect(await follow(all, item, () => {}, { signal, every: 5 })).toBe("over");
});

it("never shows an amount that is not known as nothing", () => {
  const sum = {
    usd: 0,
    countsAs: 0,
    coveredByPlan: 0,
    lines: 2,
    notKnown: 2,
    input: 9400,
    cacheWrite: 0,
    cacheRead: 54_000,
    output: 1000,
  };
  expect(costText(sum)).toBe(
    "price not known (9k tokens in, 54k from the cache, 1k out)",
  );
  expect(costText({ ...sum, usd: 0.002, notKnown: 1 })).toContain(
    "less than $0.01, and more whose price is not known",
  );
});

it("counts a yes only for exactly what was opened", () => {
  const opened = seenIn(card("a", "1", "c1"));
  expect(sameAs(card("a", "1", "c1"), opened)).toBe(true);
  expect(sameAs(card("a", "1", "c2"), opened)).toBe(false);
  expect(sameAs(card("a", "1", "c1"), undefined)).toBe(false);
});

it("says when nobody names a price, and never shows little as nothing", () => {
  const known = {
    range: { low: 0.004, high: 0.25 },
    from: "comparison" as const,
    spent: 0,
    reserved: 0,
  };
  expect(estimateText(known)).toBe(
    "It will probably cost less than $0.01 to $0.25, counted by list prices.",
  );
  const unknown = estimateText({ ...known, noPrice: ["go/free"] });
  expect(unknown).toContain("Price not known for go/free");
  expect(unknown).toContain("small size");
});
