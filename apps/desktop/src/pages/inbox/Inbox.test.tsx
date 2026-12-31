// @vitest-environment jsdom
import { screen, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { person, start, table } from "../../app/testserver.ts";
import { SessionContext } from "../../lib/session.ts";
import { frame, run, show, wait } from "../../parts/harness.tsx";
import { Inbox } from "./Inbox.tsx";
import { card, made, news, now, signed, thing } from "./testing.ts";

const me = person(["developer"]);
const alone = person(["owner"], { alone: true });

const one = thing("1", "Refunds");
const two = thing("2", "Invoices", { appId: "a2", ownerId: "p2" });
const three = thing("3", "Exports", { kind: "idea", state: "split" });
const apps = [
  { id: "a1", name: "Green Apples", key: "GA", strategy: "mvp" },
  { id: "a2", name: "Blue Boats", key: "BB", strategy: "mvp" },
];

let world = made();

const full = () => ({
  cards: [
    card("stop", "stuck", one, { waited: 40 }),
    card("first", "what", two, { waited: 90 }),
    card("late", "look", three, { waited: 3 }),
    card("theirs", "accept", two, { waits: ["p2"] }),
    card("half", "accept", three, {
      state: "signed_by_one",
      signatures: [signed("p1")],
      waits: ["p2"],
    }),
    card("done", "what", thing("4", "Emails"), {
      state: "done",
      signatures: [signed("p1")],
      waits: [],
    }),
    card("back", "what", two, {
      state: "sent_back",
      signatures: [signed("p2")],
      waits: [],
    }),
  ],
  news: [
    news("working", one, { stage: "build", agents: 3 }),
    news("merged", two),
  ],
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(now);
  start("/inbox");
  world = made();
  world.server.inbox = full();
  world.server.apps = apps;
});
afterEach(() => {
  vi.useRealTimers();
});

async function open(who = me) {
  const view = show(
    <SessionContext value={world.session}>
      <Inbox />
    </SessionContext>,
    who,
  );
  await wait();
  return view;
}

const list = () => screen.getByRole("group", { name: "Inbox" });
const cards = () => within(list()).queryAllByRole("button");
const entry = (text: string) => {
  const found = cards().find((b) => b.textContent?.includes(text));
  if (!found) throw new Error(`No card with ${text}`);
  return found;
};
/** Each group with its number. */
const groups = () =>
  [...list().querySelectorAll("section h2")].map(
    (h) => `${h.textContent}${h.nextElementSibling?.textContent}`,
  );
const radio = (name: string) => screen.getByRole("radio", { name });
const team = () => userEvent.click(radio("Team"));
const pane = () => screen.queryByRole("region", { name: "Reading pane" });
const view = async (name: RegExp, role = "menuitemcheckbox") => {
  await userEvent.click(screen.getByRole("button", { name: /^View/ }));
  await userEvent.click(screen.getByRole(role, { name }));
  await userEvent.keyboard("{Escape}");
};

describe("the list", () => {
  it("has its groups in order, each with its number, in Mine", async () => {
    await open();
    expect(groups()).toEqual([
      "Work is stopped1",
      "Waiting for you2",
      "Waiting for others1",
      "Updates1",
      "Done today1",
    ]);
    screen.getByText("3 need you");
    screen.getByText("From all your apps. Decide here, or open the work.");
    expect(entry("Question stop?").textContent).toContain("waiting 40 min");
    expect(entry("Question done?").textContent).toContain("Signed by you");
    expect(entry("Question half?").textContent).toContain("Waiting for Kim");
    screen.getByText("3 agents working", { selector: "span:last-child" });
    expect(screen.queryByText("GA-1")).toBeNull();
  });

  it("shows everything in Team, and joins what is about one thing", async () => {
    await open();
    await team();
    expect(groups()).toEqual([
      "Work is stopped1",
      "Waiting for you2",
      "Waiting for others2",
      "Updates2",
      "Done today2",
    ]);
    expect(entry("Question back?").textContent).toContain("Sent back by Kim");

    world.server.inbox = {
      cards: [
        card("first", "what", one, { waited: 90 }),
        card("late", "look", one),
      ],
      news: [],
    };
    await run(() => world.happened("decision"));
    expect(groups()).toEqual(["Waiting for you1"]);
    const joined = entry("2 decisions").textContent;
    expect(joined).toContain("Refunds");
    expect(joined).toContain("Question first?");
    expect(joined).toContain("Question late?");
    expect(joined).toContain("waiting 1 h");
    screen.getByText("2 need you");
  });

  it("has no Mine, Team or line about who decides working alone", async () => {
    await open(alone);
    expect(screen.queryByRole("radio")).toBeNull();
    expect(groups()).toContain("Done today2");
    expect(entry("Question half?").textContent).not.toContain("Waiting for");
  });

  it("searches question, reason, kind, title and number", async () => {
    await open();
    const field = screen.getByRole("searchbox", { name: "Search inbox" });
    for (const [words, found] of [
      ["question first", "Question first?"],
      ["reason late", "Question late?"],
      ["stuck", "Question stop?"],
      ["emails", "Question done?"],
      ["ga-4", "Question done?"],
    ] as const) {
      await userEvent.clear(field);
      await userEvent.type(field, words);
      expect(cards()).toHaveLength(1);
      entry(found);
    }
    await userEvent.clear(field);
    await userEvent.type(field, "zz");
    screen.getByRole("heading", { name: "Nothing matches “zz”" });
  });

  it("filters by kind, app and who it waits for", async () => {
    await open();
    await view(/^Screens/);
    expect(cards()).toHaveLength(1);
    entry("Question late?");
    await view(/^Screens/);
    await view(/^Blue Boats/);
    expect(groups()).toEqual(["Waiting for you1"]);
    await view(/^Blue Boats/);
    await view(/^Updates/);
    expect(groups()).toEqual(["Updates1"]);
    await view(/^Updates/);
    await view(/^Kim/);
    expect(groups()).toEqual(["Waiting for others1"]);
  });

  it("follows the app of the sidebar until View asks for all", async () => {
    localStorage.setItem("asmodeus.prefs.p1", JSON.stringify({ app: "a2" }));
    await open();
    expect(groups()).toEqual(["Waiting for you1"]);
    screen.getByText("1 needs you here");
    screen.getByText("Only Blue Boats. 5 more in your other apps.");
    await view(/^All your apps/);
    expect(groups()).toContain("Work is stopped1");
    screen.getByText("3 need you");
  });

  it("orders by the longest wait, or by the newest", async () => {
    await open();
    const order = () =>
      cards()
        .map((b) => b.textContent?.match(/Question (first|late)/)?.[1])
        .filter(Boolean);
    expect(order()).toEqual(["first", "late"]);
    await view(/^Newest first/, "menuitemradio");
    expect(order()).toEqual(["late", "first"]);
  });

  it("chooses the desktop notifications, for every computer", async () => {
    await open();
    await userEvent.click(screen.getByRole("button", { name: "More actions" }));
    screen.getByRole("menuitem", { name: /All.*Chosen now/ });
    await userEvent.click(screen.getByRole("menuitem", { name: /Decisions/ }));
    const on = world.server.notifications.events.filter((e) => e.desktop);
    expect(on.map((e) => e.key)).toEqual(["decision", "blocked"]);
    // The rest of the choices stays.
    expect(world.server.notifications.events[0]?.email).toBe(true);
    await wait();
    await userEvent.click(screen.getByRole("button", { name: "More actions" }));
    screen.getByRole("menuitem", { name: /Decisions.*Chosen now/ });
  });

  it("shows numbers with technical details", async () => {
    localStorage.setItem(
      "asmodeus.prefs.p1",
      JSON.stringify({ technical: true }),
    );
    await open();
    expect(entry("Question stop?").textContent).toContain("GA-1");
  });

  it("says that nothing needs the person, above what was done", async () => {
    world.server.inbox = { cards: full().cards.slice(5, 6), news: [] };
    await open();
    screen.getByRole("heading", { name: "Nothing needs you right now" });
    screen.getByText(
      "Decisions for the role Developer arrive here. Team shows what waits for others.",
    );
    expect(groups()).toEqual(["Done today1"]);
    screen.getByText("Nothing needs you");
  });

  it("is empty", async () => {
    world.server.inbox = { cards: [], news: [] };
    await open(alone);
    screen.getByText("Decisions arrive here when an agent needs you.");
    expect(screen.queryByRole("group", { name: "Inbox" })).toBeNull();
  });

  it("says why it did not load, and tries again", async () => {
    world.server.down = true;
    await open();
    screen.getByRole("alert");
    world.server.down = false;
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    await wait();
    expect(groups()).toHaveLength(5);
  });

  it("keeps what was loaded when offline", async () => {
    world = made("offline");
    world.server.inbox = full();
    await open();
    screen.getByText("No connection");
    expect(groups()).toHaveLength(5);
  });

  it("moves an answer that can be taken back to what is done", async () => {
    world.server.inbox = {
      cards: [
        card("soon", "what", one, {
          state: "done",
          since: 0,
          effectiveAt: new Date(now.getTime() + 10_000).toISOString(),
          signatures: [signed("p1")],
          waits: [],
        }),
      ],
      news: [],
    };
    await open();
    expect(entry("Question soon?").textContent).toContain(
      "Takes effect in a moment",
    );
  });
});

describe("the reading pane", () => {
  const where = () => location.pathname + location.search;

  it("opens beside the list, closes with Esc and adds nothing to Back", async () => {
    start("/inbox?f.kind=code&f.kind=plans");
    await open();
    const steps = history.length;
    await userEvent.click(entry("Question stop?"));
    expect(where()).toBe("/inbox?f.kind=code&f.kind=plans&item=1");
    const beside = within(pane() as HTMLElement);
    beside.getByRole("heading", { level: 2, name: "Refunds" });
    beside.getByText("In test");
    beside.getByText("Owned by you");
    beside.getByRole("article", { name: "Question stop?" });
    beside.getByText("Reason stop.");
    beside.getByText("You decide");
    beside.getByRole("heading", { level: 3, name: "Working on Build." });
    expect(entry("Question stop?").getAttribute("aria-current")).toBe("true");

    expect(history.length).toBe(steps);
    screen.getByRole("button", { name: "Hide reading pane" }).focus();
    await userEvent.keyboard("{Escape}");
    expect(pane()).toBeNull();
    expect(where()).toBe("/inbox?f.kind=code&f.kind=plans");
    expect(document.activeElement).toBe(entry("Question stop?"));
  });

  it("opens from a link, with all that is open and done of the thing", async () => {
    start("/inbox?item=2");
    await open();
    const beside = within(pane() as HTMLElement);
    expect(
      beside
        .getAllByRole("article")
        .map((one) => within(one).getAllByRole("heading")[0]?.textContent),
    ).toEqual(["Question first?", "Question theirs?", "Question back?"]);
    beside.getByRole("heading", { name: "It was accepted and is in main." });
    beside.getByText(/^Sent back by Kim/);
    beside.getByText("Owned by Kim");
    await userEvent.click(
      beside.getByRole("button", { name: "Open the ticket" }),
    );
    expect(frame.address).toBe("/tickets/GA-2");
  });

  it("begins with what was chosen, then what the person may decide", async () => {
    await open();
    const order = () =>
      within(pane() as HTMLElement)
        .getAllByRole("article")
        .map((one) => within(one).getAllByRole("heading")[0]?.textContent);
    await team();
    await userEvent.click(entry("Question theirs?"));
    expect(order()).toEqual([
      "Question theirs?",
      "Question first?",
      "Question back?",
    ]);
    await userEvent.click(entry("Question first?"));
    expect(order()[0]).toBe("Question first?");
    // An answer leaves the card where it is.
    const cards = full().cards.map((one) =>
      one.decision.id === "first"
        ? card("first", "what", two, { state: "done", waits: [] })
        : one,
    );
    world.server.inbox = { ...full(), cards };
    await run(() => world.happened("decision"));
    expect(order()[0]).toBe("Question first?");
  });

  it("offers no page that the role may not see", async () => {
    const access = table();
    access.tickets = { developer: "off" };
    start("/inbox?item=2");
    await open(person(["developer"], { access }));
    expect(pane()).not.toBeNull();
    expect(screen.queryByRole("button", { name: /^Open the/ })).toBeNull();
  });

  it("follows what happens elsewhere", async () => {
    start("/inbox?item=1");
    await open();
    world.server.inbox = {
      cards: [
        card("stop", "stuck", one, {
          state: "done",
          signatures: [signed("p5")],
          waits: [],
        }),
      ],
      news: [],
    };
    await run(() => world.happened("decision"));
    within(pane() as HTMLElement).getByText(/^Signed by Uli/);
    expect(screen.queryByRole("group", { name: "Inbox" })).toBeNull();

    world.server.inbox = { cards: [], news: [] };
    await run(() => world.happened("decision"));
    expect(pane()).toBeNull();
  });
});
