import type { InboxCard } from "@asmodeus/contracts";
import { expect, it } from "vitest";
import { type DecisionRow, rowsOf } from "./rows.ts";
import { ago, card, news, now, people, signed, thing } from "./testing.ts";
import { age, answered, newsWords, stateOf, whoDecides } from "./words.ts";

const who = { me: "p1", alone: false, people };
const item = thing("1", "One");
const row = (one: InboxCard) =>
  rowsOf({ cards: [one], news: [] }, now.getTime())[0] as DecisionRow;
const open = (part: Parameters<typeof card>[3]) =>
  whoDecides(row(card("x", "accept", item, part)), who);

it("says who decides when one is enough", () => {
  expect(open({ waits: ["p1"] })).toBe("You decide");
  expect(open({ waits: ["p5", "p1"] })).toBe("You or Uli. One is enough");
  expect(open({ waits: ["p2", "p3"] })).toBe("Waiting for Kim or Noa");
  expect(open({ waits: [], mayDecide: ["lead", "qa"] })).toBe(
    "Waiting for Lead or QA",
  );
  expect(open({ waits: ["p2", "p3", "p4", "p5"] })).toBe(
    "Waiting for Kim, Noa and 2 others",
  );
});

it("says who decides when each role signs", () => {
  const both = {
    rule: "each role signs",
    mayDecide: ["developer", "qa"],
  } as const;
  const each = (part: Parameters<typeof card>[3]) =>
    open({ ...both, mayDecide: ["developer", "qa"], ...part });
  expect(each({ waits: ["p1", "p2"] })).toBe("Both must sign: you and Kim");
  expect(each({ waits: ["p1", "p5", "p2"] })).toBe(
    "Both must sign: you or Uli, and Kim",
  );
  expect(
    each({
      waits: ["p2"],
      state: "signed_by_one",
      signatures: [signed("p5")],
    }),
  ).toBe("Uli signed. Still needed: Kim");
  expect(
    each({
      waits: ["p2"],
      state: "signed_by_one",
      signatures: [signed("p1")],
    }),
  ).toBe("You signed. Still needed: Kim");
  expect(each({ waits: ["p1"], mayDecide: ["developer", "design"] })).toBe(
    "Both must sign: you and Design",
  );
  expect(each({ waits: ["p1"], mayDecide: ["developer"] })).toBe("You decide");
  expect(
    each({
      waits: ["p1", "p2", "p3"],
      mayDecide: ["developer", "qa", "product"],
    }),
  ).toBe("All must sign: you, Kim and Noa");
});

it("says nothing about that working alone", () => {
  expect(
    whoDecides(row(card("x", "accept", item)), { ...who, alone: true }),
  ).toBe("");
});

it("says who answered", () => {
  const done = (part: Parameters<typeof card>[3]) =>
    answered(row(card("x", "what", item, { waits: [], ...part })), who);
  expect(done({ state: "done", signatures: [signed("p1")] })).toBe(
    "Signed by you",
  );
  expect(
    done({ state: "done", signatures: [signed("p3"), signed("p2")] }),
  ).toBe("Signed by Noa and Kim");
  expect(
    done({ state: "sent_back", signatures: [signed("p3"), signed("p2")] }),
  ).toBe("Sent back by Kim");
  expect(done({ state: "done" })).toBe("Answered");
  expect(
    done({
      state: "done",
      signatures: [signed("p1")],
      effectiveAt: new Date(now.getTime() + 5_000).toISOString(),
    }),
  ).toBe("Signed by you. Takes effect in a moment");
});

it("says how long, in minutes, hours and days", () => {
  const waited = (minutes: number) =>
    age(row(card("x", "what", item, { waited: minutes })), now.getTime());
  expect([0, 18, 130, 1500, 3000].map(waited)).toEqual([
    "just now",
    "waiting 18 min",
    "waiting 2 h",
    "waiting 1 day",
    "waiting 2 days",
  ]);
  const done = row(card("x", "what", item, { state: "done", since: 120 }));
  expect(age(done, now.getTime())).toBe("2 h ago");
});

it("says what an update is and where a thing stands", () => {
  const words = (one: Parameters<typeof newsWords>[0]["news"]) =>
    newsWords({
      type: "news",
      item: one.item,
      news: one,
      at: Date.parse(ago(1)),
    });
  expect(words(news("working", item, { stage: "map" }))).toMatchObject({
    kind: "Agent working",
    text: "Working on Screen map.",
  });
  expect(
    words(news("working", item, { stage: "build", agents: 3 })),
  ).toMatchObject({ kind: "3 agents working", text: "Working on Build." });
  expect(words(news("merged", item)).kind).toBe("In main");
  expect(words(news("finished", item)).kind).toBe("Finished");
  expect(
    words(
      news("declined", item, { by: "Dan Ruiz", why: "Too few ask for it." }),
    ),
  ).toMatchObject({
    kind: "Not going ahead",
    text: "Dan Ruiz declined your idea: Too few ask for it.",
  });
  expect(
    words(news("handed", item, { by: "Dan Ruiz", why: "Too small" })),
  ).toMatchObject({
    kind: "Comment for you",
    text: "Dan Ruiz gave you a comment on this screen: Too small",
  });
  expect(words(news("owner_offered", item, { by: "Dan Ruiz" }))).toMatchObject({
    kind: "Become the Owner",
    text: "Dan Ruiz asks you to become the Owner of the organisation.",
  });
  const tool = { kind: "person", id: "codex", title: "Codex" } as const;
  expect(
    newsWords({
      type: "news",
      item: tool,
      news: news("sign_in", tool, { by: "Dan Ruiz" }),
      at: 0,
    }).text,
  ).toBe(
    "Dan Ruiz asks you to sign in to Codex. Until then your tasks use another provider.",
  );
  const costs = { kind: "person", id: "p7", title: "Costs" } as const;
  expect(words(news("costs_asked", costs, { by: "Dan Ruiz" })).text).toBe(
    "Dan Ruiz asks to see what the AI work costs.",
  );
  const missing = { kind: "knowledge_gap", id: "g1", title: "Fees" } as const;
  expect(words(news("page_asked", missing, { by: "Dan Ruiz" })).text).toBe(
    "Dan Ruiz asks you to write the page “Fees”. Agents looked for it and found nothing.",
  );
  const invited = { kind: "person", id: "k9", title: "Invitation" } as const;
  expect(
    words(news("invite_declined", invited, { by: "kim@example.com" })).text,
  ).toBe(
    "kim@example.com declined your invitation. If that was a mistake, invite them again.",
  );
  const codex = { kind: "person", id: "codex", title: "Codex" } as const;
  expect(
    words(news("usage", codex, { used: 0.857, why: "Session" })).text,
  ).toBe("85% of “Session” of your plan with Codex is used.");
  expect(words(news("signed_out", codex)).text).toBe(
    "Your sign-in to Codex ran out. Until you sign in, your tasks use another provider.",
  );
  const page = { kind: "page", id: "k1", title: "Fees" } as const;
  expect(
    words(news("page_comment", page, { by: "Dan Ruiz", why: "Is it old?" }))
      .text,
  ).toBe("Dan Ruiz wrote below “Fees”: Is it old?");
  const wished = { kind: "person", id: "d1", title: "New app" } as const;
  expect(words(news("app_agreed", wished, { by: "Dan Ruiz" })).text).toBe(
    "Dan Ruiz agreed to the app you asked for. It is added next.",
  );
  expect(
    words(news("app_declined", wished, { by: "Dan Ruiz", why: "Too early." }))
      .text,
  ).toBe("Dan Ruiz declined the app you asked for: Too early.");
  const away = { by: "Dan Ruiz", why: "2027-01-04" };
  expect(words(news("stands_in", item, away)).text).toBe(
    "Dan Ruiz is away until Mon 4 Jan. Their decisions also come to your Inbox.",
  );
  expect(words(news("took_over", item, { by: "Dan Ruiz" })).kind).toBe(
    "You take over from Dan Ruiz",
  );
  const asks = { asks: "Dan Ruiz", jobId: "j1" };
  expect(words(news("asked", item, { ...asks, byHand: true })).text).toBe(
    "Dan Ruiz asks: do you still work on this? The agent waits until you hand it back.",
  );
  expect(words(news("asked", item, asks)).text).toContain("on your computer");
  expect(stateOf(item)).toEqual({ word: "In test", tone: "info" });
  expect(stateOf({ ...item, kind: "app" })).toBeUndefined();
});
