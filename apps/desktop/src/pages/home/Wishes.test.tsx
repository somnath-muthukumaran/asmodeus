// @vitest-environment jsdom
import type { DecisionKind, Message } from "@asmodeus/contracts";
import { screen, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../../app/api.ts";
import { person, start, table } from "../../app/testserver.ts";
import { SessionContext } from "../../lib/session.ts";
import { run, show, wait } from "../../parts/harness.tsx";
import { card as decisionCard, thing } from "../inbox/testing.ts";
import { Home } from "./Home.tsx";
import { chat, made, message, today } from "./testing.ts";
import type { Wish } from "./wishWords.ts";

const me = person(["owner"]);
let world = made();

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(today);
  start("/?chat=c1");
  world = made();
  world.server.chats = [chat(1, { appId: "a1", title: "Refunds" })];
  world.server.people = [{ id: "p2", name: "Sana Ali" }];
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

async function open(as = me, session = world.session) {
  const view = show(
    <SessionContext value={session}>
      <Home />
    </SessionContext>,
    as,
  );
  await wait();
  await wait();
  return view;
}

const wish = (part: Partial<Wish> = {}): Wish => ({
  kind: "quick_fix",
  understood: "Fix the typo on the receipt",
  risks: [],
  state: "open",
  range: { low: 0.2, high: 0.8 },
  yeses: 1,
  ...part,
});

const said = (part: Partial<Message> = {}) =>
  message(1, { text: "Fix the typo", step: "done", ...part });
const agent = (wishes: Wish[], part: Partial<Message> = {}) =>
  message(2, {
    personId: undefined as never,
    text: "I read this wish. Nothing starts until you say so.",
    answersId: "m1",
    wishes,
    ...part,
  });
const read = (...wishes: Wish[]) => {
  world.server.messages = [said(), agent(wishes)];
};

const button = (name: string | RegExp) => screen.getByRole("button", { name });
const no = (name: string | RegExp) =>
  expect(screen.queryByRole("button", { name })).toBeNull();
const press = async (name: string | RegExp) => {
  await userEvent.click(button(name));
  await wait();
};
const cards = () =>
  screen.getAllByRole("article").filter((a) => a.querySelector("h3"));
const card = () => cards()[0] as HTMLElement;
const page = () => document.body.textContent ?? "";
const bodies = () => world.server.sent.map(({ body }) => body);

describe("a message that is being read", () => {
  it.each([
    [{ step: "waiting" }, "Asmodeus is reading your message"],
    [{ step: "reading" }, "Asmodeus is reading your message"],
    [{ step: "answering", asks: true }, "Asmodeus is looking for the answer"],
  ] as const)("says %o and can be stopped", async (part, words) => {
    world.server.messages = [said(part)];
    await open();
    screen.getByText(words);
    expect(world.server.sent).toEqual([]);
    await press("Stop");
    expect(world.server.sent[0]?.path).toBe("/messages/m1/stop");
    await wait(200);
    screen.getByText("Stopped. Nothing was started.");
    await press("Try again");
    expect(world.server.sent[1]?.path).toBe("/messages/m1/again");
    await wait(200);
    screen.getByText(words);
  });

  it("says why there is no answer, and leads to Settings", async () => {
    const because =
      "No coding tool can answer now. Settings › Your providers shows why.";
    world.server.messages = [
      said({ step: "failed", noAnswerBecause: because }),
    ];
    await open();
    expect(screen.getByRole("alert").textContent).toBe(because);
    button("Try again");
    await press("Open Settings");
    expect(location.pathname).toBe("/settings/your-providers");
  });

  it("offers no Settings where they are not named", async () => {
    world.server.messages = [
      said({ step: "failed", noAnswerBecause: "The agent stopped." }),
    ];
    await open();
    button("Try again");
    no("Open Settings");
  });

  it("says nothing for a message from before there were answers", async () => {
    world.server.messages = [message(1)];
    await open();
    no("Stop");
    expect(page()).not.toMatch(/reading|Nobody answers|Stopped/);
  });
});

describe("the cards", () => {
  it("show each wish, and send nothing before a press", async () => {
    read(
      wish(),
      wish({
        kind: "idea",
        understood: "Pay in parts",
        range: { low: 18, high: 38 },
        yeses: 9,
      }),
    );
    await open();
    screen.getByText("I read this wish. Nothing starts until you say so.");
    const [fix, idea] = cards() as [HTMLElement, HTMLElement];
    expect(fix.textContent).toContain("Quick fix");
    expect(fix.textContent).toContain("under $1");
    expect(fix.textContent).toContain(
      "1 more yes after this, when somebody tried it",
    );
    expect(idea.textContent).toContain("New idea");
    expect(idea.textContent).toContain("$18 to $38");
    expect(idea.textContent).toContain(
      "about 9 yeses, from the people of each role",
    );
    expect(world.server.sent).toEqual([]);
  });

  it("never shows nothing as a price", async () => {
    read(wish({ range: undefined as never, priceNotKnown: true }));
    await open();
    expect(card().textContent).toContain("Price not known");
    expect(card().textContent).not.toContain("$");
  });

  it("leaves the price out for who does not see costs", async () => {
    read(wish({ range: undefined as never }));
    await open();
    expect(card().textContent).not.toMatch(/\$|Price/);
  });

  it("gives the names of the other kinds", async () => {
    read(
      wish({ kind: "exact" }),
      wish({ kind: "batch" }),
      wish({ kind: "clear_change" }),
    );
    await open();
    expect(cards().map((c) => c.firstChild?.textContent)).toEqual([
      "The same change in many places",
      "The same change in many places",
      "Clear change",
    ]);
  });

  it("asks what the agent was not sure of, and keeps the box", async () => {
    read(wish({ question: "Which receipt?" }));
    await open();
    expect(card().textContent).toContain(
      "Not sure yet: Which receipt? Write the answer in the box below.",
    );
    screen.getByRole("textbox", { name: "Reply to Asmodeus" });
  });

  it("says urgent", async () => {
    read(wish({ urgent: true }));
    await open();
    expect(card().textContent).toContain(
      "It goes before all other work. No check is left out.",
    );
  });

  it("says risks, and offers no small change then", async () => {
    read(wish({ kind: "clear_change", risks: ["money", "sign_in"] }));
    await open();
    expect(card().textContent).toContain(
      "Careful, this touches money, sign-in. So it is not a quick fix.",
    );
    no("It is a small change");
    button("It is only a question");
  });

  it.each([
    ["quick_fix", "It is a missing feature", "clear_change"],
    ["quick_fix", "It is only a question", "question"],
    ["exact", "It is an idea", "idea"],
    ["batch", "It is an idea", "idea"],
    ["clear_change", "It is a small change", "quick_fix"],
    ["idea", "It is a small change", "quick_fix"],
    ["idea", "It is only a question", "question"],
  ] as const)("corrects %s with one press on %s", async (kind, label, as) => {
    read(wish({ kind }));
    await open();
    await press(label);
    expect(bodies()).toEqual([
      expect.objectContaining({ wish: 0, answer: "read_as", kind: as }),
    ]);
    expect(card().textContent).toContain(
      as === "question" ? "It is answered below." : "No, throw it away",
    );
    // The focus stays with the card.
    expect(document.activeElement).not.toBe(document.body);
  });

  it("throws a wish away", async () => {
    read(wish());
    await open();
    await press("No, throw it away");
    expect(bodies()[0]).toMatchObject({ answer: "no" });
    expect(card().textContent).toContain("Thrown away");
    no("Yes, do it");
  });

  it("starts after one press, and links to what was made", async () => {
    let release = () => {};
    world.server.hold = new Promise((done) => {
      release = done;
    });
    read(wish());
    await open();
    await userEvent.dblClick(button("Yes, do it"));
    await wait();
    expect(world.server.sent).toHaveLength(1);
    expect(bodies()[0]).toMatchObject({
      wish: 0,
      answer: "yes",
      commandId: expect.any(String),
    });
    expect(card().getAttribute("aria-busy")).toBe("true");
    await run(release);
    await wait();
    expect(card().textContent).toContain(
      "GA-171started by you in Green Apples",
    );
    await press("Open GA-171");
    expect(location.pathname).toBe("/tickets/GA-171");
  });

  it("shows a refusal, and is open again", async () => {
    world.server.no = new ApiError("wrong_step", "This is already answered.");
    read(wish());
    await open();
    await press("Yes, do it");
    expect(screen.getByRole("alert").textContent).toBe(
      "This is already answered.",
    );
    expect(button("Yes, do it").getAttribute("aria-disabled")).toBeNull();
  });

  it("waits for the connection", async () => {
    world.server.hold = new Promise(() => {});
    read(wish());
    await open(me, world.cut());
    await press("Yes, do it");
    screen.getByText("This is sent as soon as the connection is back.");
    expect(card().getAttribute("aria-busy")).toBe("true");
  });

  it("offers how far a clear change goes", async () => {
    read(wish({ kind: "clear_change", yeses: 3 }));
    await open();
    expect(screen.getAllByRole("radio").map((r) => r.textContent)).toEqual([
      "All the way",
      "Up to the screens",
      "Up to the tickets",
    ]);
    await userEvent.click(
      screen.getByRole("radio", { name: "Up to the screens" }),
    );
    expect(card().textContent).toContain("stops there, goes on when you want");
    await press("Yes, start");
    expect(bodies()[0]).toMatchObject({ answer: "yes", until: "look" });
  });

  it.each([
    [2, "Orders"],
    [7, "Ledger"],
  ])("asks where, with %i places", async (count, name) => {
    const names = ["Web", "Orders", "Ledger", "Mail", "App", "Docs", "Ops"];
    read(
      wish({
        places: names.slice(0, count).map((n) => ({ id: n, name: n })),
        placeId: "Web",
      }),
    );
    await open();
    screen.getByRole("radiogroup", { name: "Where?" });
    expect(screen.getAllByRole("radio")).toHaveLength(count);
    await userEvent.click(screen.getByRole("radio", { name }));
    await press("Yes, do it");
    expect(bodies()[0]).toMatchObject({ placeId: name });
  });

  it("starts an idea, up to where the person wants", async () => {
    read(wish({ kind: "idea" }));
    await open();
    expect(card().textContent).toContain(
      "The Shaper starts now and asks its questions here.",
    );
    button("It is a small change");
    await userEvent.click(
      screen.getByRole("radio", { name: "Only the requirements" }),
    );
    await press("Yes, start");
    expect(bodies()[0]).toMatchObject({ answer: "yes", until: "what" });
  });

  it.each([
    ["quick_fix", "tickets", "Tickets"],
    ["clear_change", "ideas", "Ideas"],
  ] as const)("has no yes for %s without its page", async (kind, key, name) => {
    const access = table();
    access[key] = {};
    read(wish({ kind }));
    await open(person(["developer"], { access }));
    no(/^Yes|^Send to/);
    expect(card().textContent).toContain(`Your role does not see ${name}.`);
  });

  const mayNotStart = () => {
    const access = table();
    access.start = {};
    return person(["developer"], { access });
  };

  it.each([
    [
      "quick_fix",
      undefined,
      "Send to the Lead",
      "It goes to Tickets. The Lead",
    ],
    ["clear_change", undefined, "Send to Product", "It goes to Ideas. Product"],
    [
      "quick_fix",
      { bug: { roles: ["qa", "owner"], rule: "one is enough" } },
      "Send to QA or the Owner",
      "It goes to Tickets. QA or the Owner",
    ],
  ])("sends %s to who decides", async (kind, rules, label, words) => {
    Object.assign(world.server.apps[0] as object, { decisionRules: rules });
    read(wish({ kind: kind as Wish["kind"] }));
    await open(mayNotStart());
    button(label);
    expect(card().textContent).toContain(`${words} decides when it starts.`);
  });

  it("says who decides once it was sent", async () => {
    read(
      wish({
        state: "sent",
        itemKind: "ticket",
        itemId: "t1",
        itemNumber: "GA-171",
      }),
    );
    await open(mayNotStart());
    expect(card().textContent).toContain(
      "GA-171is in Tickets. The Lead decides when it starts.",
    );
    button("Open GA-171");
  });

  it("names no role to someone who works alone", async () => {
    read(
      wish(),
      wish({ kind: "clear_change", yeses: 4 }),
      wish({ state: "sent", itemNumber: "GA-2" }),
    );
    await open(person(["owner"], { alone: true }));
    expect(cards()[1]?.textContent).toContain("about 4 yeses");
    expect(card().textContent).toContain("1 more yes after this");
    expect(page()).not.toMatch(
      /each role|the Lead|Product|Owner|when somebody tried it/,
    );
  });
});

describe("the agent at work", () => {
  const started = () =>
    read(
      wish({
        state: "started",
        itemKind: "ticket",
        itemId: "t1",
        itemNumber: "GA-171",
      }),
    );
  const working = (n: number) => {
    world.server.answers["/ticket-progress"] = [
      { ticketId: "t1", parts: [], working: n },
    ];
  };

  it("is said only when one works", async () => {
    started();
    working(0);
    await open();
    expect(page()).not.toContain("An agent works on it now");
    no("Stop");
    working(1);
    await run(() => void world.happened("job"));
    await wait(200);
    screen.getByText("An agent works on it now");
    button("Stop");
  });

  it("is stopped without a question, with a way on", async () => {
    started();
    working(1);
    await open();
    await press("Stop");
    expect(world.server.sent[0]).toMatchObject({
      path: "/commands/pause",
      body: { itemKind: "ticket", itemId: "t1" },
    });
    expect(screen.queryByRole("dialog")).toBeNull();
    const flags = [{ kind: "paused", reason: "Paused", clearedBy: {} }];
    world.server.answers["/tickets/t1"] = { id: "t1", flags };
    await run(() => void world.happened("ticket"));
    await wait(200);
    screen.getByText("Paused. You can continue it on the ticket’s page.");
    expect(document.activeElement?.tagName).toBe("TEXTAREA");
    no("Stop");
  });
});

describe("an idea that was made here", () => {
  const thisIdea = { id: "i1", number: "IDEA-3" };
  const made = (state: string, part: object = {}, sent = false) => {
    read(
      wish({
        kind: "idea",
        state: sent ? "sent" : "started",
        itemKind: "idea",
        itemId: "i1",
        itemNumber: "IDEA-3",
      }),
    );
    world.server.answers["/ideas/i1"] = {
      ...thisIdea,
      state,
      flags: [],
      ...part,
    };
  };
  const progress = (working: number, why?: string) => {
    world.server.answers["/idea-progress"] = {
      ideas: [{ ideaId: "i1", yeses: 0, gates: 3, working, why }],
      preparing: [],
    };
  };
  const cardsOf = (...kinds: DecisionKind[]) => {
    const item = thing("1", "Reasons", {
      ...thisIdea,
      kind: "idea",
      appId: "a1",
      state: "discovery",
    });
    world.server.answers["/inbox"] = {
      cards: kinds.map((kind) =>
        decisionCard("d1", kind, item, {
          questions: [{ text: "Who reads it?", answers: ["Merchants"] }],
        }),
      ),
      news: [],
    };
  };

  it("says who decides, and what came of it", async () => {
    const access = table();
    access.start = {};
    made("new", {}, true);
    progress(0);
    await open(person(["developer"], { access }));
    screen.getByText("Product decides when it starts.");
    button("Open IDEA-3");
    // The words hold only until the yes.
    made("discovery", {}, true);
    progress(1);
    await run(() => void world.happened("idea"));
    await wait(200);
    expect(page()).not.toContain("decides when it starts");
    screen.getByText(/^The Shaper reads what is there/);
    made("declined", {}, true);
    progress(0, "We have this already.");
    await run(() => void world.happened("idea"));
    await wait(200);
    screen.getByText("Declined: We have this already.");
  });

  it("is stopped here, by who may", async () => {
    made("discovery");
    progress(0);
    await open();
    screen.getByText("It waits for an agent");
    no("Stop");
    progress(1);
    await run(() => void world.happened("job"));
    await wait(200);
    await press("Stop");
    expect(world.server.sent[0]).toMatchObject({
      path: "/commands/pause",
      body: { itemKind: "idea", itemId: "i1" },
    });
    made("discovery", { flags: [{ kind: "paused" }] });
    await run(() => void world.happened("idea"));
    await wait(200);
    screen.getByText("Paused. You can continue it on the idea’s page.");
  });

  it("has no Stop for who may not steer", async () => {
    const access = table();
    access.running = {};
    made("discovery");
    progress(1);
    await open(person(["developer"], { access }));
    screen.getByText(/^The Shaper reads/);
    no("Stop");
  });

  it("asks its questions here", async () => {
    made("discovery");
    progress(0);
    cardsOf("questions");
    await open();
    await press("Merchants");
    expect(
      (
        screen.getByRole("textbox", {
          name: "Who reads it?",
        }) as HTMLInputElement
      ).value,
    ).toBe("Merchants");
    await press("Send answers");
    expect(world.server.sent[0]).toMatchObject({
      path: "/commands/decide",
      body: { decisionId: "d1", answer: "Merchants" },
    });
  });

  it.each([
    ["requirements", "what"],
    ["screens", "look"],
    ["split", "plan_price"],
  ] as const)(
    "is decided here in %s, with the card of the Inbox",
    async (state, kind) => {
      made(state);
      progress(0);
      cardsOf(kind);
      await open();
      screen.getByRole("button", { name: /^(Approve|Yes|Start the work)/ });
      expect(page()).not.toContain("It waits");
    },
  );
});

describe("an answered question", () => {
  const answered = () => {
    world.server.messages = [
      said({ asks: true }),
      agent(
        [
          wish({
            kind: "question",
            state: "answered",
            range: undefined as never,
          }),
        ],
        { text: "In the tax file.", nothingChanged: true },
      ),
    ];
  };

  it("says that nothing was changed, without a card", async () => {
    answered();
    await open();
    screen.getByText("In the tax file.");
    screen.getByText("Nothing was changed.");
    expect(screen.queryByRole("heading", { level: 3 })).toBeNull();
  });

  it.each([
    ["It is something to change", "clear_change", "Clear change"],
    ["It is a small fix", "quick_fix", "Quick fix"],
  ])("becomes a card with %s", async (label, kind, words) => {
    answered();
    await open();
    await press(label);
    expect(bodies()[0]).toMatchObject({ answer: "read_as", kind });
    expect(card().textContent).toContain(words);
    button("No, throw it away");
    expect(document.activeElement).not.toBe(document.body);
  });
});

describe("a private chat", () => {
  beforeEach(() => {
    world.server.chats = [chat(1, { title: "Refunds" })];
    read(wish({ range: undefined as never, yeses: undefined as never }));
  });

  it("asks which app, and moves only after a yes", async () => {
    await open();
    screen.getByText("Which app is it about?");
    no("Yes, do it");
    await press("Blue Boats");
    const dialog = screen.getByRole("alertdialog", {
      name: "Move this chat to Blue Boats?",
    });
    within(dialog).getByText(
      "Everybody in Blue Boats can read it from then on, all 2 messages and the files in it. It cannot be made private again.",
    );
    expect(world.server.sent).toEqual([]);
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Move the chat" }),
    );
    await wait(50);
    expect(world.server.sent[0]).toMatchObject({
      path: "/chats/c1/move",
      body: { appId: "a2" },
    });
    screen.getByText(
      "Moved to Blue Boats by Robin Vale · the whole chat went with it",
    );
    button("Yes, do it");
    no("Move to an app");
    expect(document.activeElement).toBe(
      screen.getByRole("textbox", { name: "Reply to Asmodeus" }),
    );
  });

  it("moves from the head, with a choice of the app", async () => {
    await open();
    expect(button("Move to an app").title).toBe(
      "Move this chat to an app, so it can create ideas and tickets there",
    );
    await press("Move to an app");
    const picker = screen.getByRole("dialog");
    await userEvent.click(
      within(picker).getByRole("button", { name: "Green Apples" }),
    );
    await wait();
    screen.getByRole("alertdialog", {
      name: "Move this chat to Green Apples?",
    });
    await press("Cancel");
    expect(world.server.sent).toEqual([]);
    expect(document.activeElement).toBe(button("Move to an app"));
  });

  it("offers a choice for many apps", async () => {
    world.server.apps = "ABCDEF".split("").map((n) => ({
      id: n,
      name: `App ${n}`,
      key: n,
      strategy: "mvp",
    }));
    await open();
    await userEvent.click(screen.getByRole("radio", { name: "App C" }));
    await press("Move there");
    screen.getByRole("alertdialog", { name: "Move this chat to App C?" });
  });

  it("does not speak of everybody to someone alone", async () => {
    await open(person(["owner"], { alone: true }));
    await press("Green Apples");
    expect(screen.getByRole("alertdialog").textContent).toContain(
      "It belongs to Green Apples from then on, with all 2 messages and the files in it. This cannot be taken back.",
    );
    expect(page()).not.toContain("Everybody");
  });
});

describe("a moved chat of somebody else", () => {
  beforeEach(() => {
    world.server.chats = [
      chat(1, {
        appId: "a1",
        personId: "p2",
        shared: true,
        title: "Refunds",
      }),
    ];
    world.server.messages = [
      said({ personId: "p2" }),
      said({ id: "m3", personId: "p2", step: "reading" }),
      agent([
        wish(),
        wish({
          state: "started",
          itemKind: "ticket",
          itemId: "t1",
          itemNumber: "GA-9",
        }),
      ]),
    ];
    world.server.answers["/ticket-progress"] = [
      { ticketId: "t1", parts: [], working: 1 },
    ];
  });

  it("is read, with nothing to press that changes it", async () => {
    await open();
    screen.getByText("View only. This chat belongs to Sana Ali.");
    screen.getByText("Only Sana Ali can answer this.", { exact: false });
    screen.getByText("An agent works on it now");
    expect(screen.queryByRole("textbox")).toBeNull();
    for (const name of [
      /^Yes|^Send/,
      "No, throw it away",
      "Stop",
      "Edit",
      "Rename chat",
      /^Remove|^Delete/,
      "Move to an app",
    ]) {
      no(name);
    }
    expect(cards()[1]?.textContent).toContain(
      "GA-9started by Sana Ali in Green Apples",
    );
  });
});

describe("a changed message", () => {
  it("hides what was thrown away with the old text", async () => {
    world.server.messages = [
      said({ editedAt: today.toISOString() }),
      agent([wish({ state: "thrown" })], { text: "Old reading" }),
    ];
    await open();
    expect(screen.queryByText("Old reading")).toBeNull();
    expect(screen.queryByRole("heading", { level: 3 })).toBeNull();
  });
});
