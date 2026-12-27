import { expect, it } from "vitest";
import { groupOf, groupsOf, kindOf, nextEffect, rowsOf } from "./rows.ts";
import { ago, card, news, now, signed, thing } from "./testing.ts";

const at = now.getTime();
const one = thing("1", "One");
const later = new Date(at + 5_000).toISOString();
const rows = rowsOf(
  {
    cards: [
      card("stuck", "stuck", one),
      card("ask", "accept", one, { waited: 30 }),
      card("too", "look", one, { waited: 5 }),
      card("theirs", "what", one, { waits: ["p2"] }),
      card("half", "accept", one, {
        state: "signed_by_one",
        signatures: [signed("p1")],
        waits: ["p2"],
      }),
      card("counting", "what", one, {
        state: "done",
        effectiveAt: later,
        since: 60 * 30,
        waits: [],
        signatures: [signed("p1")],
      }),
      card("done", "what", one, {
        state: "sent_back",
        effectiveAt: ago(1),
        signatures: [signed("p2")],
        waits: [],
      }),
      card("old", "what", one, { state: "done", since: 60 * 20, waits: [] }),
      card("void", "what", one, { state: "void" }),
    ],
    news: [news("working", thing("2", "Two", { ownerId: "p2" }))],
  },
  at,
);
const ids = (team: boolean, order: "waiting" | "new" = "waiting") =>
  Object.fromEntries(
    groupsOf(rows, { me: "p1", team }, order).map((group) => [
      group.id,
      group.entries.flatMap((entry) =>
        entry.rows.map((row) =>
          row.type === "news" ? "news" : row.card.decision.id,
        ),
      ),
    ]),
  );

it("puts each row into its group and leaves out old and void ones", () => {
  expect(ids(true)).toEqual({
    stopped: ["stuck"],
    you: ["ask", "too"],
    others: ["theirs", "half"],
    updates: ["news"],
    done: ["done", "counting"],
  });
  expect(ids(true, "new").you).toEqual(["too", "ask"]);
});

it("shows in Mine only what a person signed or owns", () => {
  expect(ids(false)).toEqual({
    stopped: ["stuck"],
    you: ["ask", "too"],
    others: ["half"],
    done: ["counting"],
  });
});

it("joins what is about one thing in one group", () => {
  const you = groupsOf(rows, { me: "p1", team: true }, "waiting")[1];
  expect(you?.entries).toHaveLength(1);
  expect(you?.entries[0]?.rows).toHaveLength(2);
});

it("knows when the next answer takes effect", () => {
  expect(nextEffect(rows)).toBe(at + 5_000);
  expect(nextEffect([])).toBeUndefined();
});

it("sorts the kinds", () => {
  expect(rows.map(kindOf)).toContain("updates");
  const kind = (k: Parameters<typeof card>[1]) =>
    rowsOf({ cards: [card("x", k, one)], news: [] }, at).map(kindOf)[0];
  expect(
    (["budget", "look", "release", "access", "file"] as const).map(kind),
  ).toEqual(["plans", "screens", "code", "requests", "requests"]);
  expect(groupOf(rows[0] as never, { me: "p9", team: false })).toBeUndefined();
});
