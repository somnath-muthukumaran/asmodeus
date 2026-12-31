// @vitest-environment jsdom
import { screen, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { person, start } from "../../app/testserver.ts";
import { SessionContext } from "../../lib/session.ts";
import { frame, run, show, wait } from "../../parts/harness.tsx";
import { Tickets } from "./Tickets.tsx";
import { card, idea, made, release, ticket, today } from "./testing.ts";

const me = person(["lead"]);
const developer = person(["developer"]);
const alone = person(["owner"], { alone: true });

let world = made();

function full() {
  const { server } = world;
  server.tickets = [
    ticket(1, {
      ownerId: "p1",
      releaseId: "r1",
      ideaId: "i7",
      spend: 9.4,
      limit: 20,
      parts: ["BE"],
      needsIds: ["t2"],
      flags: [
        { kind: "stuck", reason: "Budget reached", clearedBy: {} },
        { kind: "paused", reason: "", clearedBy: {} },
      ],
    }),
    ticket(2, { releaseId: "r1", state: "in_test", kind: "bug" }),
    ticket(3, {
      state: "ready_for_plan",
      kind: "small_change",
      parts: ["FE"],
    }),
    ticket(4, { state: "released", releaseId: "r2" }),
    ticket(5, { state: "cancelled" }),
    ticket(6, { appId: "a2", state: "waiting_for_screens" }),
  ];
  server.progress = [
    {
      ticketId: "t1",
      parts: [{ part: "BE", state: "stuck", done: 2, tasks: 6 }],
      checks: { passed: 0, failed: 0, total: 8 },
      working: 0,
    },
    {
      ticketId: "t2",
      parts: [],
      checks: { passed: 4, failed: 0, total: 4 },
      working: 2,
    },
  ];
  server.cards = [card("c", "t1")];
  server.releases = [
    release(1, { date: "2026-03-08" }),
    release(2, { date: "2026-02-01", state: "released" }),
  ];
  server.ideas = [idea(7)];
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(today);
  start("/tickets");
  world = made();
  full();
});
afterEach(() => {
  vi.useRealTimers();
});

async function open(who = me) {
  const view = show(
    <SessionContext value={world.session}>
      <Tickets />
    </SessionContext>,
    who,
  );
  await wait();
  return view;
}

const list = () => screen.getByRole("group", { name: "Tickets" });
const radio = (name: string) => screen.getByRole("radio", { name });
const board = () => userEvent.click(radio("Board"));
const press = (name: RegExp | string) =>
  userEvent.click(screen.getByRole("button", { name }));
/** The numbers of the tickets on the screen. */
const numbers = () =>
  [...list().querySelectorAll("[data-row], [data-card]")]
    .map((button) => {
      const box = button.closest("li, article");
      return /GA-\d+/.exec(box?.textContent ?? "")?.[0];
    })
    .sort();
const row = (number: string) => {
  const found = [...list().querySelectorAll("li")].find((li) =>
    li.textContent?.startsWith(`${number} `),
  );
  if (!found) throw new Error(`No row ${number}`);
  return found;
};
const view = async (name: RegExp, role = "menuitemcheckbox") => {
  await press(/^View/);
  await userEvent.click(screen.getByRole(role, { name }));
  await userEvent.keyboard("{Escape}");
};

describe("the page", () => {
  it("lists the tickets with their state, parts, checks and spend", async () => {
    await open();
    screen.getByText("All apps · 5 tickets · 1 needs you");
    expect(numbers()).toEqual(["GA-1", "GA-2", "GA-3", "GA-6"]);
    const one = row("GA-1").textContent;
    for (const words of [
      "In dev",
      "Backend",
      "2/6",
      "0/8",
      "$9.40 of $20",
      "Needs you · 1",
      "Stuck: budget reached",
      "+2",
      "Also: Paused, Waits for GA-2",
    ]) {
      expect(one).toContain(words);
    }
    expect(row("GA-2").textContent).toContain("4/4, all passed");
    within(row("GA-2")).getByRole("img", { name: "Bug" });
    expect(row("GA-3").textContent).toContain("Waiting for a ticket plan");
    expect(within(row("GA-1")).getByText("+2").title).toBe(
      "Paused · Waits for GA-2",
    );
    expect(list().textContent).not.toContain("$0");
  });

  it("has the same tickets on a board with eight columns", async () => {
    await open();
    await board();
    expect(location.search).toBe("?layout=board");
    expect(
      within(list())
        .getAllByRole("heading", { level: 3 })
        .map((h) => h.textContent),
    ).toEqual([
      "Waiting for screens",
      "Ready for plan",
      "Ticket plan",
      "In dev",
      "In review",
      "In test",
      "Ready to release",
      "Released",
    ]);
    // Without lanes the released one stands in its column.
    expect(numbers()).toEqual(["GA-1", "GA-2", "GA-3", "GA-4", "GA-6"]);
    screen.getByText("All apps · 5 tickets · 1 needs you");
    screen.getByText("Needs you: Plan and price");
    screen.getByText("2 agents working");
    screen.getByText("2/6");
    expect(screen.getByText("+3").title).toBe(
      "Stuck: budget reached · Paused · Waits for GA-2",
    );
  });

  it("folds the released lane on the board too", async () => {
    await open();
    await board();
    await view(/^Release$/, "menuitemradio");
    expect(numbers()).not.toContain("GA-4");
    await press(/GA-R2 · Release 2/);
    expect(numbers()).toContain("GA-4");
  });

  it("takes the layout from the address", async () => {
    history.replaceState(null, "", "/tickets?layout=board");
    await open();
    expect(radio("Board").getAttribute("aria-checked")).toBe("true");
    await userEvent.click(radio("List"));
    expect(location.search).toBe("");
  });

  it("groups by release with lateness, and folds the released", async () => {
    await open();
    screen.getByText("was planned for 8 Mar · 2 tickets");
    screen.getByText("2 days late");
    screen.getByText("released · 1 ticket");
    expect(screen.queryByText("Ticket 4")).toBeNull();
    await press(/GA-R2 · Release 2/);
    screen.getByText("Ticket 4");
    await press("Open the release Release 1");
    expect(location.pathname).toBe("/releases/GA-R1");
  });

  it("unfolds the released while something is left out", async () => {
    await open();
    await userEvent.type(
      screen.getByRole("searchbox", { name: "Search tickets" }),
      "ticket 4",
    );
    screen.getByText("Ticket 4");
  });

  it("groups by idea", async () => {
    await open();
    await view(/^Idea$/, "menuitemradio");
    screen.getByText("IDEA-7 · Idea 7");
    screen.getByText("No idea");
    await press("Open the idea Idea 7");
    expect(location.pathname).toBe("/ideas/IDEA-7");
  });

  it("groups by owner", async () => {
    await open();
    await view(/^Owner$/, "menuitemradio");
    screen.getByRole("button", { name: "Kim Sand" });
    screen.getByRole("button", { name: "Robin Vale" });
    screen.getByText("1 needs you");
  });

  it.each([
    ["State", /^Stuck/, ["GA-1"]],
    ["Release", /^GA-R1/, ["GA-1", "GA-2"]],
    ["Kind of work", /^Small change/, ["GA-3"]],
    ["Work by", /^Frontend/, ["GA-3"]],
    ["Owner", /^Robin Vale/, ["GA-1"]],
  ])("filters by %s", async (_, option, left) => {
    await open();
    await view(option);
    expect(numbers()).toEqual(left);
  });

  it("takes two filters together, and clears both", async () => {
    await open();
    await view(/^GA-R1/);
    await view(/^Bug/);
    expect(numbers()).toEqual(["GA-2"]);
    await press(/^View/);
    await userEvent.click(screen.getByText("Clear filters"));
    await userEvent.keyboard("{Escape}");
    expect(numbers()).toHaveLength(4);
  });

  it("says when a price is not known", async () => {
    world.server.tickets = [
      ticket(1, { releaseId: "r1", spend: 2, limit: 20, priceNotKnown: true }),
      ticket(2, { releaseId: "r1", limit: 20, priceNotKnown: true }),
    ];
    await open();
    expect(row("GA-1").textContent).toContain(
      "$2.00 of $20. Some work has no known price",
    );
    within(row("GA-1")).getByTitle("Some work has no known price");
    expect(row("GA-2").textContent).toContain("price not knownlimit $20");
    screen.getByText("at least $2.00 of $40");
  });

  it("opens a ticket from a row and from a card", async () => {
    await open();
    await press(/Ticket 1/);
    expect(location.pathname).toBe("/tickets/GA-1");
    await run(() => frame.go("/tickets?layout=board", true));
    await press("Ticket 2");
    expect(location.pathname).toBe("/tickets/GA-2");
  });

  it("counts its filters, and clears them at once", async () => {
    await open();
    await press(/^View/);
    const option = screen.getByRole("menuitemcheckbox", { name: /In test/ });
    expect(option.textContent).toContain("1");
    await userEvent.click(option);
    await userEvent.click(
      screen.getByRole("menuitemcheckbox", { name: /Cancelled/ }),
    );
    await userEvent.keyboard("{Escape}");
    screen.getByText("All apps · 2 of 6 tickets");
    expect(numbers()).toEqual(["GA-2", "GA-5"]);
    await board();
    expect(numbers()).toEqual(["GA-2", "GA-5"]);
    await press(/^View/);
    await userEvent.click(screen.getByText("Clear filters"));
    await userEvent.keyboard("{Escape}");
    screen.getByText("All apps · 5 tickets · 1 needs you");
  });

  it("shows only the chosen app", async () => {
    localStorage.setItem("asmodeus.prefs.p1", JSON.stringify({ app: "a2" }));
    await open();
    screen.getByText("Blue Boats · 1 ticket");
    expect(numbers()).toEqual(["GA-6"]);
  });

  it("keeps in Mine what the person owns or has to decide", async () => {
    await open();
    await userEvent.click(radio("Mine"));
    expect(numbers()).toEqual(["GA-1"]);
  });

  it("leaves out money without the right to see it", async () => {
    await open(developer);
    expect(screen.queryByText("Spend")).toBeNull();
    expect(list().textContent).not.toContain("$");
  });

  it("has no owners, Mine or Team working alone", async () => {
    await open(alone);
    expect(screen.queryByRole("radio", { name: "Mine" })).toBeNull();
    expect(screen.queryByText("Owner")).toBeNull();
    expect(within(list()).queryByRole("img", { name: "Kim Sand" })).toBeNull();
    await press(/^View/);
    expect(screen.queryByRole("menuitemradio", { name: "Owner" })).toBeNull();
    expect(screen.queryByText("Waits for a person")).toBeNull();
  });

  it("does not ask for what the person may not see", async () => {
    const access = { ...me.access };
    access.ideas = {};
    access.releases = {};
    await open(person(["lead"], { access }));
    expect(world.server.asked).not.toContain("/ideas");
    expect(world.server.asked).not.toContain("/releases");
    expect(screen.queryByText(/GA-R1/)).toBeNull();
    expect(numbers()).toHaveLength(5);
  });

  it("works without releases and ideas when the server refuses", async () => {
    world.server.closed = ["/releases", "/ideas"];
    await open();
    expect(screen.queryByText(/GA-R1/)).toBeNull();
    expect(numbers()).toHaveLength(5);
  });

  it("says when there is nothing yet", async () => {
    world.server.tickets = [];
    await open();
    screen.getByText("No tickets yet");
  });

  it("offers to clear when nothing matches", async () => {
    await open();
    await userEvent.type(
      screen.getByRole("searchbox", { name: "Search tickets" }),
      "zebra",
    );
    screen.getByText("Nothing matches “zebra”");
    await press("Clear search and filters");
    expect(numbers()).toHaveLength(4);
  });

  it("offers to try again after an error, and follows events", async () => {
    world.server.down = true;
    await open();
    screen.getByText("The server does not answer.");
    world.server.down = false;
    await press("Try again");
    await wait();
    expect(numbers()).toHaveLength(4);
    world.server.tickets = [...world.server.tickets, ticket(7)];
    await run(() => world.happened("ticket"));
    expect(numbers()).toHaveLength(5);
  });

  it("keeps what was loaded without a connection", async () => {
    world = made("reconnecting" as never);
    full();
    await open();
    screen.getByText("No connection");
    expect(numbers()).toHaveLength(4);
  });

  it("shows 500 tickets in both layouts", async () => {
    world.server.tickets = Array.from({ length: 500 }, (_, i) => ticket(i + 1));
    await open();
    expect(numbers()).toHaveLength(500);
    await board();
    expect(numbers()).toHaveLength(500);
  }, 30_000);

  it("makes a new release with a name and a date, and opens it", async () => {
    await open();
    await press("New release");
    const dialog = within(screen.getByRole("dialog", { name: "New release" }));
    await userEvent.type(
      dialog.getByRole("textbox", { name: "Name" }),
      "January fixes",
    );
    await userEvent.type(dialog.getByLabelText("Date"), "2026-03-01");
    dialog.getByText("This date is in the past.");
    await press("Create release");
    expect(world.server.sent.at(-1)).toMatchObject({
      path: "/releases",
      body: { appId: "a1", name: "January fixes", date: "2026-03-01" },
    });
    expect(location.pathname).toBe("/releases/GA-7");
  });

  it("offers a new release only to those who plan them", async () => {
    await open(developer);
    expect(screen.queryByRole("button", { name: "New release" })).toBeNull();
  });
});
