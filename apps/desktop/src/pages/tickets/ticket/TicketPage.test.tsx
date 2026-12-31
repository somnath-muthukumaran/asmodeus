// @vitest-environment jsdom
import type { Ticket } from "@asmodeus/contracts";
import { screen, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../../../app/api.ts";
import { person, start } from "../../../app/testserver.ts";
import { SessionContext } from "../../../lib/session.ts";
import { frame, show, wait } from "../../../parts/harness.tsx";
import { TicketPage } from "./TicketPage.tsx";
import {
  decision,
  document,
  entryOf,
  event,
  world as made,
  run,
  task,
} from "./testing.ts";

vi.mock("../../../parts/takeover/TakeOver.tsx", () => ({
  TakeOver: ({ name }: { name: string }) => <span>Hands for {name}</span>,
}));

const me = person(["owner"]);
const developer = person(["developer"], { id: "p9" });
const alone = person(["owner"], { alone: true });

let world = made();

/** The ticket of the page. */
const first = () => world.server.tickets[0] as Ticket;

beforeEach(() => {
  localStorage.clear();
  start("/tickets/GA-1");
  world = made();
  const { server } = world;
  server.cards = [decision("c1")];
  server.runs = [run("j1", { doing: "Writing the endpoint" })];
  server.tasks = [task(3)];
  server.entries = [
    event("create"),
    entryOf(decision("c1").decision),
    {
      at: "2026-03-09T11:00:00Z",
      instruction: {
        personId: "p1",
        text: "Keep it small",
        time: "2026-03-09T11:00:00Z",
        readAt: "2026-03-09T11:01:00Z",
      },
    },
    {
      at: "2026-03-09T12:00:00Z",
      report: {
        jobId: "j0",
        stage: "build",
        part: "BE",
        byHand: true,
        done: ["The endpoint"],
        open: ["The errors"],
      },
    },
  ];
  server.documents = [document("d1")];
  server.ideaDocuments = [document("d2", { type: "requirements", version: 2 })];
});

async function open(who = me, address = "/tickets/GA-1") {
  start(address);
  return shown(who);
}

async function shown(who = me) {
  const view = show(
    <SessionContext value={world.session}>
      <TicketPage />
    </SessionContext>,
    who,
  );
  await wait();
  await wait();
  return view;
}

const tab = (name: RegExp) => screen.getByRole("tab", { name });
const press = async (name: RegExp | string) => {
  await userEvent.click(screen.getByRole("button", { name }));
  await wait();
};
const menu = async () => press("More actions");
const items = () =>
  screen.getAllByRole("menuitem").map((item) => item.textContent);
const choose = async (name: RegExp) => {
  await userEvent.click(screen.getByRole("menuitem", { name }));
  await wait();
};
const sent = () => world.server.sent.map((s) => [s.method, s.path, s.body]);
const text = () => window.document.body.textContent ?? "";

describe("the head", () => {
  it("shows the ticket with its release, idea, owner, parts, checks and spend", async () => {
    await open();
    screen.getByRole("heading", { level: 1, name: "Ticket 1" });
    for (const words of [
      "GA-1",
      "Green Apples",
      "GA-R1 · Release 1",
      "From IDEA-7 · Idea 7",
      "Robin Vale",
      "In dev",
      "Backend, Working, 2/6",
      "0 of 8 checks passed",
      "$9.40 of $20 spent",
      "Needs you · 1",
    ]) {
      expect(text()).toContain(words);
    }
  });

  it("shows no amounts without the right to see costs", async () => {
    const who = person(["developer"]);
    who.access.costs = { ...who.access.costs, developer: "off" };
    await open(who);
    expect(text()).not.toContain("$");
  });

  it("leads from a flag to what clears it", async () => {
    await open(me, "/tickets/GA-1?tab=overview");
    await press(/^Needs you · 1/);
    expect(location.search).toBe("");
    expect(window.document.activeElement?.getAttribute("data-decision")).toBe(
      "c1",
    );
  });

  it("says that no ticket has the number", async () => {
    await open(me, "/tickets/GA-99");
    screen.getByText("No ticket has this number");
  });

  it("says that the ticket did not load", async () => {
    world.server.down = true;
    await open();
    screen.getByText("The server does not answer.");
  });
});

describe("the tabs", () => {
  it("has six, with their counts, and keeps the chosen one in the address", async () => {
    await open();
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual([
      "Conversation 1",
      "Overview",
      "Work graph",
      "Changes",
      "Checks 0/8",
      "Documents 2",
    ]);
    await userEvent.click(tab(/^Work graph/));
    expect(location.search).toBe("?tab=graph");
    screen.getByRole("region", { name: "Parts of the ticket" });
  });

  it("opens the tab of the address", async () => {
    await open(me, "/tickets/GA-1?tab=checks");
    await wait();
    screen.getByText("No checks yet");
  });
});

describe("the conversation", () => {
  const box = () => screen.getByRole("textbox", { name: /^Ask about/ });

  it("mixes events, decisions, instructions and reports in order", async () => {
    await open();
    const all = text();
    const order = [
      "Kim Sand wrote this ticket.",
      "Question c1?",
      "Keep it small",
      "A person finished this by hand.",
    ].map((words) => all.indexOf(words));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(order[0]).toBeGreaterThan(-1);
    screen.getByText("For the agents · Read");
    screen.getByRole("article", { name: /^Builder · Backend/ });
    screen.getByText("The errors");
  });

  it("has the work of the agents in it, live and later", async () => {
    await open();
    const live = screen.getByRole("region", { name: /at work$/ });
    expect(live.textContent).toContain("Writing the endpoint");
    screen.getByText("See what it did");
    // Nothing is asked for before it is opened.
    expect(world.server.asked.some((path) => /^\/runs\//.test(path))).toBe(
      false,
    );
    await userEvent.click(
      within(live).getByRole("button", { name: "Open the run" }),
    );
    expect(frame.address).toBe("/running?run=j1");
  });

  it("shows what a person sent back, with what went along", async () => {
    world.server.entries = [
      {
        at: "2026-03-09T11:00:00Z",
        asked: {
          personId: "p1",
          at: "2026-03-09T11:00:00Z",
          text: "Make the button blue",
          stage: "build",
          along: [
            {
              kind: "comment",
              personId: "p1",
              at: "2026-03-09T10:59:00Z",
              text: "This one",
              place: "src/a.ts:2",
            },
          ],
          done: [],
        },
      },
    ];
    await open();
    screen.getByText("Make the button blue");
    screen.getByText("Sent back to the Builder");
    screen.getByText("This one");
    expect(screen.queryByText("src/a.ts:2")).toBeNull();
  });

  it("says why work came back without a person", async () => {
    world.server.entries = [
      {
        at: "2026-03-09T11:00:00Z",
        back: { stage: "build", reasons: ["Tests: adds up fails"] },
      },
    ];
    await open();
    screen.getByText("Came back to the Builder");
    screen.getByText("Tests: adds up fails");
  });

  it("sends a question, or an instruction for who may steer", async () => {
    await open();
    await userEvent.type(box(), "Why?");
    await press("Send");
    await press("Send to: Ask");
    await userEvent.click(screen.getByRole("button", { name: /^Agent/ }));
    screen.getByText(
      "All agents of this ticket read it at their next checkpoint.",
    );
    await userEvent.type(box(), "Use less");
    await press("Send");
    expect(sent()).toMatchObject([
      ["POST", "/tickets/t1/messages", { text: "Why?", kind: "question" }],
      ["POST", "/tickets/t1/messages", { kind: "instruction" }],
    ]);
  });

  it("stops for now what works, until something is written", async () => {
    await open();
    await userEvent.type(box(), "x");
    expect(screen.queryByRole("button", { name: "Stop for now" })).toBeNull();
    await userEvent.clear(box());
    await press("Stop for now");
    expect(sent()).toMatchObject([
      ["POST", "/commands/pause", { itemKind: "ticket", itemId: "t1" }],
    ]);
  });

  it("offers no choice to who may not steer", async () => {
    await open(developer);
    box();
    expect(screen.queryByRole("button", { name: "Stop for now" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Send to/ })).toBeNull();
  });

  it("puts a refused message back into the box", async () => {
    await open();
    world.server.no = new ApiError("wrong_step", "Nobody would read it.");
    await userEvent.type(box(), "Stop that");
    await press("Send");
    screen.getByText("Nobody would read it.");
    expect((box() as HTMLTextAreaElement).value).toBe("Stop that");
  });

  it("keeps a draft, and takes a message while offline", async () => {
    world = made("offline");
    const view = await open();
    await userEvent.type(box(), "Later");
    view.unmount();
    await shown();
    expect((box() as HTMLTextAreaElement).value).toBe("Later");
    await press("Send");
    screen.getByText("This is sent as soon as the connection is back.");
  });
});

describe("the overview", () => {
  it("sums up, shows each part with what it does, and what comes next", async () => {
    await open(me, "/tickets/GA-1?tab=overview");
    for (const words of [
      "It is being built. Backend has 2 of 6 tasks done and is working.",
      "Backend 3",
      "Writing the endpoint",
      "Hands for Backend 3",
      "0 of 8 checks passed",
      "What happens next",
    ]) {
      expect(text()).toContain(words);
    }
    expect(text()).not.toContain("GA-1-BE.T3");
  });

  it("says why a run waits, and leads to its decision", async () => {
    world.server.runs = [
      run("j1", { state: "stuck", because: "Two changes", decisionId: "c1" }),
      run("j2", {
        state: "with_person",
        taskNumber: "GA-1-BE.T4",
        byHand: {
          personId: "p2",
          since: "2026-03-09T10:00:00Z",
          state: "open",
          where: "editor",
          opens: 1,
          files: [],
        } as never,
      }),
    ];
    await open(me, "/tickets/GA-1?tab=overview");
    expect(text()).toContain("Stuck: Two changes");
    expect(text()).toContain("With Kim Sand");
    await press("Decide: Backend 3");
    expect(location.search).toBe("");
  });

  it("shows the repositories of a ticket that changes several", async () => {
    first().repositories = [
      { repositoryId: "a", branch: "ticket/ga-1", merged: true },
      { repositoryId: "b", branch: "ticket/ga-1", merged: false },
    ];
    await open(me, "/tickets/GA-1?tab=overview");
    screen.getByRole("heading", { name: "Where it changes" });
    screen.getByText("1 of 2 merged");
  });

  it("shows several copies of the Builder, and how many groups are done", async () => {
    const files = (from: number, most: number) =>
      Array.from({ length: most }, (_, i) => `texts/${from + i}.md`);
    world.server.tasks = [
      task(1, { group: "trial", files: files(0, 5), state: "done" }),
      task(2, {
        group: "group",
        files: files(5, 25),
        state: "done",
        leftOut: [{ file: "texts/7.md", reason: "It quotes a letter." }],
      }),
      task(3, { group: "group", files: files(30, 25), state: "working" }),
      task(4, { group: "group", files: files(55, 25), state: "working" }),
      task(5, { group: "group", files: files(80, 2), state: "stopped" }),
      task(6, { group: "shared", files: ["words.json"] }),
    ];
    world.server.runs = [
      run("j1", { taskNumber: "GA-1-BE.T3" }),
      run("j2", { taskNumber: "GA-1-BE.T4" }),
    ];
    await open(me, "/tickets/GA-1?tab=overview");
    expect(text()).toContain("2 of 5 groups are done");
    expect(text()).toContain(
      "82 files, the same change in each. A trial with 5 files was checked first",
    );
    screen.getByText("1 of 3 groups");
    screen.getByText("3 of them are left as they are");
    expect(text()).toContain("texts/7.md It quotes a letter.");
    expect(text()).toContain("texts/81.md A person skipped this group.");
    expect(text()).toContain("Files that all places need");
    expect(screen.getAllByText(/^Backend [34]$/)).toHaveLength(2);
  });

  it("says why a ticket cannot be started without access to its code", async () => {
    first().repositories = [
      { repositoryId: "other", branch: "ticket/ga-1", merged: false },
      { repositoryId: "repo1", branch: "ticket/ga-1", merged: false },
    ];
    const closed = { ...me, person: { ...me.person, unreachable: ["repo1"] } };
    await open(closed, "/tickets/GA-1?tab=overview");
    expect(text()).toContain(
      "This ticket changes orchard, and you have no access to that code",
    );
    screen.getByText("No access");
  });

  it("shows every run as paused after a pause", async () => {
    world.server.runs = [run("j1"), run("j2", { taskNumber: "GA-1-BE.T4" })];
    world.server.after = () => {
      const { server } = world;
      server.runs = server.runs.map((r) => ({ ...r, state: "paused" }));
    };
    await open(me, "/tickets/GA-1?tab=overview");
    await menu();
    await choose(/^Pause/);
    await wait(200);
    expect(sent()).toMatchObject([
      ["POST", "/commands/pause", { itemKind: "ticket", itemId: "t1" }],
    ]);
    // The part, and each of the two runs.
    expect(screen.getAllByText("Paused").length).toBeGreaterThanOrEqual(3);
  });
});

describe("the documents", () => {
  it("lists what was read and written, with a reader beside", async () => {
    await open(me, "/tickets/GA-1?tab=documents");
    const list = screen.getByRole("list", { name: "Documents" });
    expect(within(list).getAllByRole("button")).toHaveLength(2);
    screen.getByText("Text of d2");
    await userEvent.click(
      within(list).getAllByRole("button")[1] as HTMLElement,
    );
    await wait();
    screen.getByText("Text of d1");
  });
});

describe("the side panel", () => {
  const side = () =>
    screen.queryByRole("complementary", { name: "About this ticket" });

  it("shows parts, decisions, linked tickets, people and events", async () => {
    first().needsIds = ["t2"];
    await open();
    const panel = within(side() as HTMLElement);
    for (const name of [
      "Status by part",
      "Needs you",
      "Linked tickets",
      "People",
      "Recent",
    ]) {
      panel.getByRole("heading", { name });
    }
    panel.getByRole("button", { name: "GA-2 Second" });
    panel.getByText(/blocked by · Green Apples · this app/);
    panel.getByText("Owner");
  });

  it("closes and opens", async () => {
    await open();
    await press("Hide side panel");
    expect(side()).toBeNull();
    await press("Show side panel");
    expect(side()).not.toBeNull();
  });

  it("hides owners and people when working alone", async () => {
    await open(alone);
    expect(within(side() as HTMLElement).queryByText("People")).toBeNull();
    expect(text()).not.toContain("Owner");
  });
});

describe("more actions", () => {
  it("shows the owner everything that can be done", async () => {
    await open();
    await menu();
    expect(items()).toEqual([
      "Copy linkapp link",
      "Change owner",
      "Edit title",
      "Move to another release",
      "Change the limit",
      "Pause",
      "Cancel ticket",
    ]);
  });

  it("shows others only what they may do", async () => {
    const who = person(["qa"], { id: "p9" });
    await open(who);
    await menu();
    expect(items()).toEqual(["Copy linkapp link"]);
  });

  it("copies the app link", async () => {
    const user = userEvent.setup();
    await open();
    await user.click(screen.getByRole("button", { name: "More actions" }));
    await user.click(screen.getByRole("menuitem", { name: /^Copy link/ }));
    await wait();
    expect(await navigator.clipboard.readText()).toBe(
      "asmodeus://open/tickets/GA-1",
    );
  });

  it("saves the title, the release and the limit", async () => {
    await open();
    await menu();
    await choose(/^Edit title/);
    const title = screen.getByRole("textbox", { name: "Title" });
    await userEvent.clear(title);
    await userEvent.type(title, "New name");
    await press("Save");
    await menu();
    await choose(/^Move to another release/);
    await userEvent.click(screen.getByRole("radio", { name: "No release" }));
    await press("Save");
    await menu();
    await choose(/^Change the limit/);
    const limit = screen.getByRole("textbox", { name: "Limit in dollars" });
    await userEvent.clear(limit);
    await userEvent.type(limit, "30");
    await press("Save");
    expect(sent()).toEqual([
      ["PATCH", "/tickets/t1", { revision: 1, title: "New name" }],
      ["PATCH", "/tickets/t1", { revision: 1, releaseId: "" }],
      ["PATCH", "/tickets/t1", { revision: 1, limit: 30 }],
    ]);
  });

  it("asks before it cancels", async () => {
    await open();
    await menu();
    await choose(/^Cancel ticket/);
    expect(sent()).toEqual([]);
    screen.getByRole("alertdialog", { name: "Cancel GA-1?" });
    await press("Cancel ticket");
    expect(sent()).toMatchObject([["POST", "/commands/cancel", {}]]);
  });
});

describe("what a ticket waits for", () => {
  it("says that nothing is built before the screens are signed", async () => {
    Object.assign(first(), {
      state: "waiting_for_screens",
      covers: { points: [], screenIds: ["s1"] },
    });
    await open(me, "/tickets/GA-1?tab=overview");
    screen.getByRole("button", { name: /^Waits for 1 screen to be signed/ });
    expect(text()).toContain("nothing is built before that");
  });

  it("says view only to who can change nothing", async () => {
    await open(person(["qa"], { id: "p9" }));
    screen.getByText("You can read this ticket and ask about it.");
  });

  it("is taken back from its menu, only while its release is open", async () => {
    Object.assign(first(), {
      state: "ready_to_release",
      repositories: [{ repositoryId: "repo1", branch: "b", merged: true }],
    });
    const view = await open();
    await menu();
    await choose(/^Take it back/);
    await userEvent.type(screen.getByRole("textbox", { name: "Reason" }), "No");
    await press("Take it back");
    expect(sent()).toEqual([
      [
        "POST",
        "/commands/take-back",
        expect.objectContaining({ ticketId: "t1", reason: "No" }),
      ],
    ]);
    view.unmount();
    for (const one of world.server.releases) one.state = "ready_to_release";
    await open();
    await menu();
    expect(items().join()).not.toContain("Take it back");
  });
});
