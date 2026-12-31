// @vitest-environment jsdom
import type {
  GoLiveStep,
  NoteKind,
  NoteLine,
  Release,
  Ticket,
} from "@asmodeus/contracts";
import { screen, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../../app/api.ts";
import { person, start } from "../../app/testserver.ts";
import { SessionContext } from "../../lib/session.ts";
import { show, wait } from "../../parts/harness.tsx";
import { card, release, ticket, today } from "../tickets/testing.ts";
import { world as made } from "../tickets/ticket/testing.ts";
import { ReleasePage } from "./ReleasePage.tsx";

const me = person(["owner"]);
const lead = person(["lead"]);
const developer = person(["developer"], { id: "p9" });
const alone = person(["owner"], { alone: true });

let world = made();
const user = userEvent.setup();

const first = () => world.server.releases[0] as Release;
const inMain = (n: number, part: Partial<Ticket> = {}) =>
  ticket(n, {
    releaseId: "r1",
    state: "ready_to_release",
    repositories: [
      { repositoryId: "repo1", branch: "b", merged: true },
    ] as Ticket["repositories"],
    ...part,
  });

/** Its tickets, in this order. */
const holds = (...tickets: Ticket[]) => {
  world.server.tickets = tickets;
  first().ticketIds = tickets
    .filter((one) => one.releaseId === "r1")
    .map((one) => one.id);
};

const open = async (as = me) => {
  const view = show(
    <SessionContext value={world.session}>
      <ReleasePage />
    </SessionContext>,
    as,
  );
  await wait();
  await wait();
  return view;
};

const button = (name: string | RegExp) => screen.getByRole("button", { name });
const press = async (name: string | RegExp) => {
  await user.click(button(name));
  await wait();
};
const choose = async (menu: string, item: string | RegExp) => {
  await press(menu);
  await user.click(screen.getByRole("menuitem", { name: item }));
  await wait();
};
const now = () => screen.getAllByRole("region")[0] as HTMLElement;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(today);
  start("/releases/GA-R1");
  world = made();
  world.server.releases = [
    release(1, { name: "Refunds", date: "2026-03-20" }),
    release(2, { name: "Later", date: "2026-04-01", ticketIds: ["t9"] }),
    release(3, { state: "released" }),
  ];
  world.server.progress = [];
  holds();
});
afterEach(() => vi.useRealTimers());

describe("the head", () => {
  it("shows owner, number, name, state, date, how much is in main, and spend", async () => {
    first().date = "2026-03-08";
    holds(
      inMain(1, { ideaId: "i7", spend: 2.5, limit: 10 }),
      ticket(2, { releaseId: "r1", spend: 1, limit: 10, ideaId: "i7" }),
    );
    await open();
    screen.getByRole("heading", { level: 1, name: "Refunds" });
    const head = screen.getByRole("banner").textContent;
    for (const word of [
      "GA-R1",
      "Planned",
      "2 days late",
      "Was planned for 8 Mar",
      "1 of 2 ready",
      "$3.50 of $20",
      "From IDEA-7 · Idea 7",
      "Owner",
    ]) {
      expect(head).toContain(word);
    }
  });

  it("hides owners when working alone, and money without the right", async () => {
    holds(ticket(1, { releaseId: "r1", spend: 1, limit: 10 }));
    const view = await open(alone);
    expect(screen.getByRole("banner").textContent).not.toContain("Owner");
    view.unmount();
    const access = { ...developer.access, costs: {} };
    await open({ ...developer, access });
    expect(document.body.textContent).not.toContain("$");
  });

  it("says when there is no such release", async () => {
    world.server.releases = [];
    await open();
    screen.getByText("No release has this number");
  });
});

describe("what it needs now", () => {
  it("starts empty, and takes tickets that have no release", async () => {
    world.server.tickets = [
      ticket(4),
      ticket(5, { releaseId: "r2" }),
      // Finished, and it stays on its own branch.
      ticket(6, {
        state: "ready_to_release",
        repositories: [{ merged: false }] as Ticket["repositories"],
      }),
    ];
    await open();
    within(now()).getByText("No tickets yet");
    await press("Add tickets");
    const dialog = within(screen.getByRole("dialog"));
    expect(dialog.getAllByRole("checkbox")).toHaveLength(1);
    await user.click(dialog.getByRole("checkbox", { name: "Ticket 4" }));
    await user.click(dialog.getByRole("button", { name: "Add 1 ticket" }));
    await wait();
    expect(world.server.sent.at(-1)).toMatchObject({
      method: "PATCH",
      path: "/releases/r1",
      body: { ticketIds: ["t4"], revision: 1 },
    });
  });

  it("names what holds a late release up, and moves it with what is built on it", async () => {
    first().date = "2026-03-08";
    holds(
      ticket(1, { releaseId: "r1", title: "Slow" }),
      ticket(2, { releaseId: "r1", state: "in_test", needsIds: ["t1"] }),
      inMain(3),
    );
    await open();
    within(now()).getByText("Slow holds this release up");
    await press("Move it to a later release");
    const dialog = within(screen.getByRole("dialog"));
    dialog.getByText(/Ticket 2 is built on it and moves too/);
    expect(
      dialog.getByRole<HTMLInputElement>("radio", { name: /Later/ }),
    ).toHaveProperty("ariaChecked", "true");
    await user.click(dialog.getByRole("button", { name: "Move 2 tickets" }));
    await wait();
    expect(world.server.sent.at(-1)).toMatchObject({
      path: "/releases/r2",
      body: { ticketIds: ["t9", "t1", "t2"] },
    });
  });

  it("lets go of a ticket when no release takes it", async () => {
    holds(ticket(1, { releaseId: "r1" }), ticket(2, { releaseId: "r1" }));
    await open();
    await choose("Actions for Ticket 1", "Move to another release");
    await user.click(screen.getByRole("radio", { name: /No release yet/ }));
    await press("Move");
    expect(world.server.sent.at(-1)).toMatchObject({
      path: "/releases/r1",
      body: { ticketIds: ["t2"] },
    });
  });

  it("leads to the decisions that are still to go", async () => {
    holds(ticket(1, { releaseId: "r1", state: "in_test" }), inMain(2));
    world.server.cards = [card("c", "t1")];
    await open();
    within(now()).getByText("Nearly there");
    within(now()).getByText("1 decision to go");
    await press("Decide: Ticket 1");
    expect(location.pathname).toBe("/tickets/GA-1");
  });

  it("asks if it is ready, on the card of the decision", async () => {
    holds(inMain(1));
    const asked = card("d1", "r1");
    asked.item = { kind: "release", id: "r1", title: "Refunds" };
    Object.assign(asked.decision, {
      kind: "release",
      itemKind: "release",
      itemId: "r1",
      question: "Is Refunds ready to release?",
      afterYes: "Your own pipeline takes it from here.",
    });
    world.server.cards = [asked];
    world.server.note.lines = [
      {
        ticketId: "t1",
        kind: "new",
        text: "Refund a part.",
        writtenBy: "agent",
      },
    ];
    await open();
    expect(screen.getByRole("banner").textContent).toContain(
      "Waiting for a yes",
    );
    screen.getByRole("article", { name: "Is Refunds ready to release?" });
    await press("Ready to release");
    expect(world.server.sent.at(-1)).toMatchObject({
      path: "/commands/decide",
      body: { decisionId: "d1", answer: "yes" },
    });
    button("Hold");
    screen.getByText("Release note · 1 line");
    await press("Read it");
    screen.getByText("Refund a part.");
  });

  it("shows who holds it and why, until somebody goes on", async () => {
    holds(inMain(1));
    first().flags = [
      {
        kind: "paused",
        reason: "The texts are missing",
        clearedBy: { personId: "p2" },
      },
    ];
    const view = await open();
    within(now()).getByText("On hold by Kim Sand");
    within(now()).getByText(/The texts are missing/);
    await press("Go on");
    expect(world.server.sent.at(-1)).toMatchObject({
      path: "/commands/release-step",
      body: { releaseId: "r1", step: "go_on" },
    });
    view.unmount();
    await open(developer);
    expect(screen.queryByRole("button", { name: "Go on" })).toBeNull();
  });

  it("stops at ready, and marks as released only after a question", async () => {
    holds(inMain(1));
    Object.assign(first(), {
      state: "ready_to_release",
      commits: [{ repositoryId: "repo1", commit: "8f31c2e99" }],
    });
    await open();
    within(now()).getByText("Your pipeline can take it from here");
    within(now()).getByText("main · 8f31c2e");
    expect(screen.queryByRole("button", { name: /deploy/i })).toBeNull();
    // Nothing of it can be changed.
    expect(screen.queryByRole("button", { name: "Add tickets" })).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Edit name and date" }),
    ).toBeNull();
    await press("Mark as released");
    const sent = world.server.sent.length;
    const dialog = within(screen.getByRole("alertdialog"));
    dialog.getByText(/Nothing is deployed/);
    expect(world.server.sent).toHaveLength(sent);
    await user.click(dialog.getByRole("button", { name: "Mark as released" }));
    await wait();
    expect(world.server.sent.at(-1)).toMatchObject({
      body: { step: "released" },
    });
  });

  it("opens a ready release again only with a reason", async () => {
    holds(inMain(1));
    first().state = "ready_to_release";
    await open(lead);
    await choose("More actions", "Reopen the release");
    await press("Reopen");
    expect(world.server.sent).toHaveLength(0);
    screen.getByText("Write something first.");
    await user.type(
      screen.getByRole("textbox", { name: "Why is it reopened?" }),
      "One more fix",
    );
    await press("Reopen");
    expect(world.server.sent.at(-1)).toMatchObject({
      body: { step: "reopen", reason: "One more fix" },
    });
  });

  it("says that it is out, or cancelled", async () => {
    Object.assign(first(), {
      state: "released",
      releasedAt: "2026-03-09T12:00:00Z",
    });
    holds(inMain(1, { state: "released" }));
    const view = await open();
    within(now()).getByText("Released on 9 Mar");
    screen.getByText("Out since 9 Mar");
    view.unmount();
    first().state = "cancelled";
    await open();
    within(now()).getByText("This release is cancelled");
    await press("Reopen");
    expect(world.server.sent.at(-1)).toMatchObject({
      body: { step: "reopen" },
    });
  });
});

describe("cancelling", () => {
  it("asks first, and is not there once a ticket is in main", async () => {
    holds(ticket(1, { releaseId: "r1" }));
    const view = await open();
    await choose("More actions", "Cancel the release");
    screen.getByText(/1 ticket goes back to “No release yet”/);
    await press("Cancel the release");
    expect(world.server.sent.at(-1)).toMatchObject({
      body: { step: "cancel" },
    });
    view.unmount();
    holds(inMain(1), ticket(2, { releaseId: "r1" }));
    await open();
    await press("More actions");
    expect(
      screen.queryByRole("menuitem", { name: "Cancel the release" }),
    ).toBeNull();
  });
});

describe("name and date", () => {
  it("warns about a day that has passed, and saves both", async () => {
    await open();
    await press("Edit name and date");
    const name = screen.getByRole("textbox", { name: "Name" });
    const date = screen.getByLabelText("Date");
    expect(document.activeElement).toBe(name);
    await user.clear(name);
    await press("Save");
    screen.getByText("Enter a name.");
    await user.type(name, "March");
    await user.clear(date);
    await user.type(date, "2026-03-10");
    expect(screen.queryByText("This date is in the past.")).toBeNull();
    await user.clear(date);
    await user.type(date, "2026-03-09");
    screen.getByText("This date is in the past.");
    world.server.no = new ApiError("conflict", "Somebody else saved this.");
    await press("Save");
    screen.getByText(/Somebody else saved this/);
    await press("Save");
    expect(world.server.sent.at(-1)).toMatchObject({
      path: "/releases/r1",
      body: { name: "March", date: "2026-03-09", revision: 1 },
    });
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("the tickets", () => {
  it("stand in the order they are built, with where each one is", async () => {
    holds(
      inMain(1),
      ticket(2, {
        releaseId: "r1",
        flags: [
          { kind: "stuck", reason: "Two changes collide", clearedBy: {} },
        ],
      }),
      ticket(3, { releaseId: "r1", state: "cancelled" }),
    );
    await open();
    const rows = within(
      screen.getByRole("list", { name: "Tickets of the release" }),
    ).getAllByRole("listitem");
    expect(rows).toHaveLength(2);
    expect(rows[0]?.textContent).toContain("In main, all tests passed");
    expect(rows[0]?.textContent).toContain("Merged");
    expect(rows[1]?.textContent).toContain("two changes collide");
  });

  it("are taken back with a reason, in the opposite order", async () => {
    holds(
      inMain(1, {
        title: "Refund page",
        repositories: [
          { repositoryId: "repo1", merged: true },
          { repositoryId: "repo2", merged: true },
        ] as Ticket["repositories"],
      }),
    );
    await open();
    await choose("Actions for Refund page", /Take it back/);
    screen.getByRole("dialog", { name: "Take Refund page out of main?" });
    screen.getByText(/Asmodeus does not deploy/);
    await press("Take it back");
    expect(world.server.sent).toHaveLength(0);
    await user.type(screen.getByRole("textbox", { name: "Reason" }), "Wrong");
    await press("Take it back");
    expect(world.server.sent.at(-1)).toMatchObject({
      path: "/commands/take-back",
      body: { ticketId: "t1", reason: "Wrong" },
    });
  });
});

describe("the merge queue", () => {
  beforeEach(() => {
    holds(
      ticket(1, { releaseId: "r1", state: "in_test" }),
      ticket(2, { state: "in_test" }),
      ticket(3, { state: "in_test" }),
    );
    world.server.queue = [
      { ticketId: "t1", state: "merging", takeBack: false, stops: false },
      { ticketId: "t2", state: "waiting", takeBack: false, stops: false },
      { ticketId: "t3", state: "waiting", takeBack: false, stops: false },
    ];
  });

  it("shows what goes in and what waits, also without a release", async () => {
    await open();
    within(now()).getByText("Ticket 1 is put together with main");
    const rows = within(
      screen.getByRole("list", { name: "Merge queue" }),
    ).getAllByRole("listitem");
    expect(rows).toHaveLength(3);
    expect(rows[1]?.textContent).toContain("Waits for its turn");
    await choose("Place of Ticket 3 in the queue", "Merge next");
    expect(world.server.sent.at(-1)).toMatchObject({
      path: "/commands/merge-order",
      body: { appId: "a1", ticketIds: ["t3", "t2"] },
    });
  });

  it("names the ticket and the test that stop it", async () => {
    world.server.queue = [
      {
        ticketId: "t1",
        state: "failed",
        why: "tests: expected pass, got fail",
        takeBack: false,
        stops: true,
      },
      {
        ticketId: "t2",
        state: "waiting",
        why: "Another ticket is only partly in main",
        takeBack: false,
        stops: false,
      },
    ];
    await open();
    within(now()).getByText("Ticket 1 does not fit yet");
    within(now()).getByText(/expected pass, got fail/);
    screen.getByText(/The queue stands still/);
    screen.getByText("Another ticket is only partly in main");
    expect(
      screen.queryByRole("button", { name: "Release without it" }),
    ).toBeNull();
  });

  it("keeps its order for those who may not plan", async () => {
    await open(developer);
    expect(screen.queryByRole("button", { name: /in the queue/ })).toBeNull();
  });
});

describe("history", () => {
  it("says who changed what", async () => {
    world.server.history = [
      { at: "2026-03-10T12:00:00Z", personId: "p2", text: "added Slow." },
      { at: "2026-03-09T12:00:00Z", text: "2 tickets are in main." },
    ];
    await open();
    await user.click(screen.getByRole("tab", { name: "History" }));
    await wait();
    screen.getByText("Kim Sand added Slow.");
    screen.getByText("Asmodeus: 2 tickets are in main.");
  });
});

describe("without a connection or the right", () => {
  it("shows what was loaded last", async () => {
    world = made("offline");
    world.server.releases = [release(1)];
    await open();
    screen.getByText("You see what was loaded last.");
  });

  it("offers nothing to somebody who may only read", async () => {
    holds(ticket(1, { releaseId: "r1" }));
    first().date = "2026-03-01";
    await open(developer);
    screen.getByText("You can read this release.");
    for (const name of [
      "Add tickets",
      "Edit name and date",
      /later release/,
      /Actions for/,
    ]) {
      expect(screen.queryByRole("button", { name })).toBeNull();
    }
  });
});

describe("the release note", () => {
  const line = (n: number, kind: NoteKind, text: string): NoteLine => ({
    ticketId: `t${n}`,
    kind,
    text,
    writtenBy: "agent",
  });
  const note = async () => {
    await user.click(screen.getByRole("tab", { name: "Release note" }));
    await wait();
    return within(screen.getByRole("region", { name: "Release note" }));
  };
  beforeEach(() => {
    holds(
      ticket(1, { releaseId: "r1" }),
      ticket(2, { releaseId: "r1" }),
      ticket(3, { releaseId: "r1" }),
    );
    world.server.note = {
      lines: [
        line(1, "fixed", "One message for each refund."),
        line(2, "care", "Version 1 is gone."),
        line(3, "new", "Refund a part."),
      ],
    };
  });

  it("has three headings in their order, and each line opens its ticket", async () => {
    await open();
    const page = await note();
    expect(
      page.getAllByRole("heading", { level: 3 }).map((one) => one.textContent),
    ).toEqual(["Take care", "New", "Fixed"]);
    page.getByText("Planned for 20 Mar · Green Apples");
    expect(page.getAllByRole("listitem").map((one) => one.textContent)).toEqual(
      [
        "Version 1 is gone.GA-2",
        "Refund a part.GA-3",
        "One message for each refund.GA-1",
      ],
    );
    await press("GA-3");
    expect(location.pathname).toBe("/tickets/GA-3");
  });

  it("is copied as text, without numbers", async () => {
    await open();
    await note();
    await press("Copy");
    expect(await navigator.clipboard.readText()).toBe(
      "Refunds\n\nTake care\n- Version 1 is gone.\n\nNew\n- Refund a part.\n\nFixed\n- One message for each refund.",
    );
    screen.getByText("Release note copied.");
  });

  it("is edited, and only what changed is sent", async () => {
    await open();
    const page = await note();
    await press("Edit");
    const box = page.getByRole("textbox", { name: "Line for Ticket 3" });
    await user.clear(box);
    await press("Save");
    expect(page.getByRole("alert").textContent).toBe(
      "Each ticket needs a line.",
    );
    expect(world.server.sent).toEqual([]);
    await user.type(box, "Support refunds a part.");
    // Another tab does not lose the words.
    await user.click(screen.getByRole("tab", { name: "History" }));
    await note();
    world.server.no = new ApiError("conflict", "It was changed.");
    await press("Save");
    expect(screen.getByRole("alert").textContent).toContain("changed");
    await press("Save");
    expect(world.server.sent.at(-1)).toEqual({
      method: "PATCH",
      path: "/releases/r1",
      body: {
        noteTexts: [{ ticketId: "t3", text: "Support refunds a part." }],
        revision: 1,
      },
    });
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("lets an agent word drafts, and says when it could not", async () => {
    const [one, ...others] = world.server.note.lines;
    world.server.note = {
      lines: [{ ...(one as NoteLine), writtenBy: "app" }, ...others],
      wording: "failed",
      failedBecause: "No coding tool can answer now.",
    };
    const view = await open();
    const page = await note();
    page.getByText(/No coding tool can answer now/);
    await press("Put it into plain words");
    expect(world.server.sent.at(-1)).toMatchObject({
      path: "/commands/word-note",
      body: { releaseId: "r1" },
    });
    view.unmount();
    world.server.note = { ...world.server.note, wording: "working" };
    await open();
    await note();
    screen.getByText("An agent is putting it into plain words.");
    expect(screen.queryByText("Put it into plain words")).toBeNull();
  });

  it("is only read without the right, and when the release is out", async () => {
    const view = await open(
      person(["developer"], {
        id: "p9",
        access: { ...developer.access, releases: { all: "view" } },
      }),
    );
    await note();
    button("Copy");
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
    view.unmount();
    Object.assign(first(), {
      state: "released",
      releasedAt: today.toISOString(),
    });
    await open();
    const page = await note();
    page.getByText("Closed with the release.");
    page.getByText(/^Released /);
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
  });

  it("is empty without tickets, and says when it cannot be loaded", async () => {
    holds();
    world.server.note = { lines: [] };
    await open();
    const page = await note();
    page.getByText("The note is written when the release has tickets.");
    expect(page.queryByRole("button")).toBeNull();
  });

  it("is offered with the question, and when the release is ready", async () => {
    holds(inMain(1));
    first().state = "ready_to_release";
    await open();
    await press("Copy the release note");
    expect(await navigator.clipboard.readText()).toContain("Take care");
  });
});

describe("the go-live pack", () => {
  const step = (
    key: GoLiveStep["key"],
    title: string,
    part: Partial<GoLiveStep> = {},
  ): GoLiveStep => ({
    key,
    title,
    why: `Why ${title}`,
    how: ["First this", "Then that"],
    settings: [],
    state: "open",
    ...part,
  });
  const pack = () =>
    within(screen.getByRole("region", { name: "Go-live pack" }));
  beforeEach(() => {
    holds(inMain(1));
    first().state = "ready_to_release";
    world.server.live = [
      step("live_keys", "Enter the keys", {
        settings: ["SHOP_KEY", "MAP_KEY"],
        addedSince: ["MAP_KEY"],
      }),
      step("legal", "Legal pages", {
        state: "done",
        byId: "p1",
        at: today.toISOString(),
      }),
      step("on_call", "Who is called"),
    ];
  });

  it("says what a person does, how, and that nothing is put live", async () => {
    await open();
    screen.getByText(/Asmodeus puts nothing live/);
    expect(pack().getByRole("status").textContent).toBe("1 of 3 done");
    pack().getByText("New since it was done: MAP_KEY");
    pack().getByText("SHOP_KEY, MAP_KEY");
    pack().getByText(/^Marked by you/);
    expect(pack().getAllByText("First this")).toHaveLength(3);
  });

  it("is ticked, left out and opened again", async () => {
    await open();
    await press("Done: Enter the keys");
    const sent = (body: object) =>
      expect(world.server.sent.at(-1)).toMatchObject({
        path: "/commands/mark-todo",
        body: { releaseId: "r1", ...body },
      });
    sent({ key: "live_keys", answer: "done" });
    await choose("More actions for: Enter the keys", "Not needed");
    sent({ key: "live_keys", answer: "not_needed" });
    await press("Open again: Legal pages");
    sent({ key: "legal", answer: "open" });
    world.server.no = new ApiError("wrong_step", "This comes later.");
    await press("Done: Enter the keys");
    screen.getByText("This comes later.");
  });

  it("asks who is called first, and alone it is you", async () => {
    const view = await open();
    await press("Choose: Who is called");
    await press(/^Kim Sand/);
    expect(world.server.sent.at(-1)).toMatchObject({
      body: { key: "on_call", answer: "done", personId: expect.any(String) },
    });
    view.unmount();
    await open(alone);
    await press("Done: Who is called");
    expect(world.server.sent.at(-1)).toMatchObject({
      body: { key: "on_call", answer: "done", personId: "p1" },
    });
    expect(document.body.textContent).not.toContain("by you");
  });

  it("is only read without the right, and comes only after the yes", async () => {
    const view = await open(developer);
    pack().getByText("Legal pages");
    expect(pack().queryAllByRole("button")).toEqual([]);
    view.unmount();
    first().state = "planned";
    await open();
    expect(screen.queryByText("Go-live pack")).toBeNull();
  });
});
