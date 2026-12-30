// @vitest-environment jsdom
import type { Event, InboxCard, RunList, RunRow } from "@asmodeus/contracts";
import { act, fireEvent, screen } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type Api, ApiError } from "../../app/api.ts";
import { person, start, table } from "../../app/testserver.ts";
import { type Connection, connectionOf } from "../../lib/connection.ts";
import { Outbox } from "../../lib/outbox.ts";
import { type Session, SessionContext } from "../../lib/session.ts";
import { frame, show, wait } from "../../parts/harness.tsx";
import { card, people } from "../tickets/testing.ts";
import { run } from "../tickets/ticket/testing.ts";
import { Running } from "./Running.tsx";

const lead = person(["lead"]);
const developer = person(["developer"]);
const alone = person(["owner"], { alone: true });

const apps = [
  { id: "a1", name: "Green Apples", key: "GA", strategy: "mvp" },
  { id: "a2", name: "Blue Boats", key: "BB", strategy: "mvp" },
];

function made(state: Connection["state"] = "online") {
  const hearing = new Set<(event?: Event) => void>();
  const server = {
    runs: [] as RunRow[],
    lastHour: { usd: 5.9, priceNotKnown: false } as RunList["lastHour"],
    allPaused: undefined as RunList["allPaused"],
    cards: [] as InboxCard[],
    sent: [] as { path: string; body: unknown }[],
    asked: [] as string[],
    down: false,
    firstWork: undefined as unknown,
    no: undefined as ApiError | undefined,
  };
  const read = (path: string): unknown => {
    if (path === "/people") return people;
    if (path === "/apps") return apps;
    if (path === "/apps/a1/first-work") return server.firstWork;
    if (path === "/inbox") return { cards: server.cards, news: [] };
    const working = (app?: string) =>
      server.runs.filter(
        (r) => r.state === "working" && (!app || r.appId === app),
      ).length;
    return {
      runs: server.runs,
      working: working(),
      apps: apps.map((a, n) => ({
        appId: a.id,
        working: working(a.id),
        most: n ? 4 : 12,
      })),
      lastHour: server.lastHour,
      ...(server.allPaused && { allPaused: server.allPaused }),
    } satisfies RunList;
  };
  const api = {
    request: async (
      path: string,
      { method = "GET", body }: { method?: string; body?: unknown } = {},
    ) => {
      if (method !== "GET") {
        server.sent.push({ path, body });
        if (server.no) throw server.no;
        server.allPaused = path.endsWith("pause-all")
          ? { personId: "p1", at: new Date().toISOString() }
          : undefined;
        return {};
      }
      server.asked.push(path);
      if (server.down) {
        throw new ApiError("internal", "The server does not answer.");
      }
      return read(path);
    },
  } as unknown as Api;
  const outbox = new Outbox(api, "p1", () => {});
  outbox.start();
  const session: Session = {
    api,
    connection:
      state === "online"
        ? { state }
        : connectionOf({ online: false, server: false, alone: false }),
    outbox,
    listen: (hear) => {
      hearing.add(hear);
      return () => hearing.delete(hear);
    },
    last: new Map(),
  };
  return { server, session };
}

let world = made();

/** A run of a stage, without a task. */
const planning = () => {
  const { part, taskNumber, ...rest } = run("s", {
    state: "waiting_to_start",
    stage: "plan",
    mayTakeOver: false,
  });
  return rest;
};

const full = () => {
  world.server.runs = [
    run("w", {
      personId: "p1",
      provider: "claude",
      model: "claude-sonnet-5-5",
      doing: "Writing the service",
      usd: 0.92,
    }),
    run("o", {
      personId: "p2",
      state: "stuck",
      because: "Its budget is used up",
      decisionId: "c",
      itemId: "t2",
      number: "GA-2",
      title: "Second",
      part: "FE",
      taskNumber: "GA-2-FE.T1",
      maySteer: false,
      mayTakeOver: false,
      priceNotKnown: true,
      tokens: 12400,
    }),
    planning(),
    run("b", {
      appId: "a2",
      itemKind: "idea",
      itemId: "i7",
      number: "IDEA-7",
      taskNumber: "IDEA-7-BE.T9",
    }),
  ];
};

beforeEach(() => {
  start("/running");
  world = made();
  full();
});
afterEach(() => {
  vi.useRealTimers();
});

async function open(who = lead) {
  const view = show(
    <SessionContext value={world.session}>
      <Running />
    </SessionContext>,
    who,
  );
  await wait();
  return view;
}

const press = (name: RegExp | string) =>
  userEvent.click(screen.getByRole("button", { name }));
const button = (name: string) => screen.queryByRole("button", { name });
const list = () => screen.getByRole("group", { name: "Runs" });
const row = (title: string) => {
  const found = [...list().querySelectorAll("li")].find((li) =>
    li.querySelector("[data-row]")?.textContent?.startsWith(title),
  );
  if (!found) throw new Error(`No row ${title}`);
  return found;
};
const inApp = () =>
  localStorage.setItem("asmodeus.prefs.p1", JSON.stringify({ app: "a1" }));

describe("the list", () => {
  it("shows the runs by status, with agent, place, model, time and cost", async () => {
    await open();
    screen.getByText("2 working · 1 stuck · 1 to start");
    expect(
      screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent),
    ).toEqual([
      "Needs attention",
      "Working",
      "Waiting to start",
      "Finished or stopped, last hour",
    ]);
    screen.getByText("Nothing finished in the last hour.");
    const mine = row("Backend 3").textContent;
    for (const words of [
      "GA-1 · Ticket 1 · This computer",
      "Writing the service",
      "Claude Code · Sonnet 5.5",
      "$0.92",
    ]) {
      expect(mine).toContain(words);
    }
    const other = row("Frontend 1").textContent;
    for (const words of [
      "Kim's computer",
      "Stuck: its budget is used up",
      "price not known",
      "12,400 tokens",
    ]) {
      expect(other).toContain(words);
    }
    expect(other).not.toContain("$0");
    expect(row("Planner").textContent).not.toContain("price");
  });

  it("offers to take over only the own run", async () => {
    await open();
    expect(screen.getAllByRole("button", { name: "Take over" })).toHaveLength(
      1,
    );
    expect(row("Backend 3").textContent).toContain("Take over");
  });

  it("lets who may not steer a run ask its owner, once", async () => {
    await open();
    expect(screen.getAllByRole("button", { name: /^Ask/ })).toHaveLength(1);
    await press("Ask Kim");
    await wait();
    expect(world.server.sent).toMatchObject([
      { path: "/commands/ask-owner", body: { jobId: "o" } },
    ]);
    expect(button("Asked Kim")).toHaveProperty("disabled", true);
    screen.getByText("Kim has your question in Inbox.");
  });

  it("groups by ticket and by agent", async () => {
    await open();
    await press(/^View/);
    await userEvent.click(
      screen.getByRole("menuitemradio", { name: /By ticket/ }),
    );
    await userEvent.keyboard("{Escape}");
    expect(
      screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent),
    ).toEqual(["GA-2 · Second", "GA-1 · Ticket 1", "IDEA-7 · Ticket 1"]);
    await press(/^View/);
    await userEvent.click(
      screen.getByRole("menuitemradio", { name: /By agent/ }),
    );
    await userEvent.keyboard("{Escape}");
    expect(
      screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent),
    ).toEqual(["Frontend builder", "Backend builder", "Planner"]);
  });

  it("opens the card in the inbox, else the page of the item", async () => {
    world.server.cards = [card("c", "t2")];
    await open();
    await press(/^Frontend 1/);
    expect(frame.address).toBe("/inbox?item=t2");
    await press(/^Planner/);
    expect(frame.address).toBe("/tickets/GA-1");
    await press("Backend 3");
    expect(frame.address).toBe("/tickets/GA-1");
  });

  it("opens the ticket when the person does not see the card", async () => {
    await open();
    await press(/^Frontend 1/);
    expect(frame.address).toBe("/tickets/GA-2");
  });

  it("shows only the own runs on Mine", async () => {
    await open();
    await userEvent.click(screen.getByRole("radio", { name: "Mine" }));
    expect(list().querySelectorAll("li")).toHaveLength(1);
    expect(list().textContent).not.toContain("This computer ·");
  });

  it("knows nothing of owners when working alone", async () => {
    await open(alone);
    expect(screen.queryByRole("radio", { name: "Mine" })).toBeNull();
    expect(list().textContent).not.toMatch(/(This|'s) computer/);
  });

  it("hides costs from who may not see them", async () => {
    await open(developer);
    expect(document.body.textContent).not.toContain("$");
    expect(document.body.textContent).not.toContain("price not known");
    await press(/agents working/);
    expect(screen.queryByText("Spend, last hour")).toBeNull();
    expect(
      screen.queryByRole("link", { name: "Change the limits" }),
    ).toBeNull();
  });
});

describe("the meter", () => {
  it("shows agents against the limits and the spend", async () => {
    await open(person(["owner"]));
    await press(/2 of 16 agents working.*\$5\.90\/h/);
    const panel = screen.getByRole("dialog", { name: "Agents and spend" });
    for (const words of [
      "Claude Code1",
      "At most 12 at once in Green Apples.",
      "At most 4 at once in Blue Boats.",
      "Spend, last hour",
    ]) {
      expect(panel.textContent).toContain(words);
    }
    expect(
      screen
        .getByRole("link", { name: "Change the limits" })
        .getAttribute("href"),
    ).toBe("/settings/limits");
  });

  it("follows the open app and says when a price is not known", async () => {
    inApp();
    world.server.lastHour = { priceNotKnown: true };
    await open();
    screen.getByText("1 working · 1 stuck · 1 to start · 1 in other apps");
    screen.getByRole("button", {
      name: /1 of 12 agents working.*price not known/,
    });
  });
});

describe("pause all", () => {
  it("asks first, sends one command and continues", async () => {
    await open();
    await press("Pause all");
    screen.getByText(
      "2 agents stop now and the work is saved, also on the computers of other people. Nothing new starts until the Owner, an Admin or the Lead continues.",
    );
    expect(world.server.sent).toEqual([]);
    const dialog = screen.getByRole("alertdialog");
    const yes = [...dialog.querySelectorAll("button")].find(
      (b) => b.textContent === "Pause all",
    ) as HTMLButtonElement;
    fireEvent.click(yes);
    fireEvent.click(yes);
    await wait();
    expect(world.server.sent.map((s) => s.path)).toEqual([
      "/commands/pause-all",
    ]);
    expect(world.server.sent[0]?.body).toHaveProperty("commandId");
    screen.getByText("All agents are paused.");
    screen.getByText(/^You paused all agents at /);

    await press("Continue all");
    await wait();
    expect(world.server.sent.at(-1)?.path).toBe("/commands/continue-all");
    screen.getByText("All agents go on from their last checkpoint.");
    expect(button("Pause all")).not.toBeNull();
  });

  it("can be taken back", async () => {
    await open();
    await press("Pause all");
    const dialog = screen.getByRole("alertdialog");
    await userEvent.click(
      [...dialog.querySelectorAll("button")].find(
        (b) => b.textContent === "Pause all",
      ) as HTMLButtonElement,
    );
    await wait();
    await press("Undo");
    await wait();
    expect(world.server.sent.at(-1)?.path).toBe("/commands/continue-all");
  });

  it("says nothing of others when working alone", async () => {
    await open(alone);
    await press("Pause all");
    screen.getByText(
      "2 agents stop now and the work is saved. Nothing new starts until you continue.",
    );
  });

  it("names the roles from the access table", async () => {
    const access = table();
    access.pause = { ...access.pause, developer: "on" };
    await open(person(["developer"], { access }));
    await press("Pause all");
    screen.getByText(/until the Owner, an Admin, the Lead or a developer/);
  });

  it("is off while nothing works or waits", async () => {
    world.server.runs = [run("d", { state: "finished" })];
    await open();
    const pause = screen.getByRole<HTMLButtonElement>("button", {
      name: "Pause all",
    });
    expect(pause.disabled).toBe(true);
    expect(pause.title).toBe("No agent is working");
    expect(list().textContent).toContain("Finished");
  });

  it("is not there without the right, and the pause still shows", async () => {
    world.server.allPaused = { personId: "p2", at: new Date().toISOString() };
    await open(developer);
    expect(button("Pause all")).toBeNull();
    expect(button("Continue all")).toBeNull();
    screen.getByText(/^Kim Sand paused all agents at /);
  });

  it("says why continuing was refused", async () => {
    world.server.allPaused = { personId: "p2", at: new Date().toISOString() };
    world.server.no = new ApiError("not_allowed", "Your role cannot do that.");
    await open();
    await press("Continue all");
    await wait();
    expect(screen.getByRole("alert").textContent).toBe(
      "Your role cannot do that.",
    );
  });
});

describe("states", () => {
  it("is loading before the first answer", () => {
    show(
      <SessionContext value={world.session}>
        <Running />
      </SessionContext>,
      lead,
    );
    screen.getByText("Loading…");
  });

  it("says that it did not load, and tries again", async () => {
    world.server.down = true;
    await open();
    screen.getByText("The server does not answer.");
    world.server.down = false;
    await press("Try again");
    await wait();
    list();
  });

  it("says that offline shows what was loaded last", async () => {
    world = made("offline");
    full();
    await open();
    screen.getByText("You see what was loaded last.");
    list();
  });

  it("says that nothing runs", async () => {
    world.server.runs = [];
    await open();
    screen.getByText("Nothing is running right now.");
    await press("Open Tickets");
    expect(frame.address).toBe("/tickets");
  });

  it("says that only other apps have agents", async () => {
    inApp();
    world.server.runs = [run("b", { appId: "a2" })];
    await open();
    screen.getByText("Nothing runs in Green Apples.");
    screen.getByText(/^1 agent is in your other apps/);
  });

  it("says that no run matches", async () => {
    await open();
    await userEvent.type(screen.getByRole("searchbox"), "zebra");
    screen.getByText("No run matches “zebra”");
    screen.getByText(
      "Search looks at tasks, tickets and agents that run now or ran in the last hour.",
    );
    // The field has a button of the same name.
    await userEvent.click(
      screen.getAllByRole("button", { name: "Clear search" }).at(-1) as Element,
    );
    list();
  });

  it("loads again every few seconds while an agent works", async () => {
    vi.useFakeTimers();
    const asked = () =>
      world.server.asked.filter((path) => path === "/runs").length;
    const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
    const view = show(
      <SessionContext value={world.session}>
        <Running />
      </SessionContext>,
      lead,
    );
    await pass(10);
    expect(asked()).toBe(1);
    await pass(5000);
    expect(asked()).toBe(2);
    const hidden = vi
      .spyOn(document, "visibilityState", "get")
      .mockReturnValue("hidden");
    await pass(5000);
    expect(asked()).toBe(2);
    hidden.mockRestore();
    view.unmount();
    await pass(20_000);
    expect(asked()).toBe(2);
  });
});

describe("work that waits for the first yes", () => {
  it("says so for each app that still asks", async () => {
    world.server.runs = [run("s", { state: "waiting_to_start" })];
    world.server.firstWork = { needed: true, work: [], tools: [] };
    await open();
    expect(document.body.textContent).toContain(
      "Waits for your yes to tool and model in Green Apples",
    );
  });
});
