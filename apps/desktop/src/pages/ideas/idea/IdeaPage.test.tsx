// @vitest-environment jsdom
import type {
  Document,
  Idea,
  InboxCard,
  ItemEntry,
  RunRow,
  StageKey,
  StageRun,
} from "@asmodeus/contracts";
import { cleanup, screen, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import { ApiError } from "../../../app/api.ts";
import { person, start } from "../../../app/testserver.ts";
import { SessionContext } from "../../../lib/session.ts";
import { show, wait } from "../../../parts/harness.tsx";
import { card, idea as inBuild, made, ticket } from "../../tickets/testing.ts";
import { document, run } from "../../tickets/ticket/testing.ts";
import { firstWords, stagesOf, stopsWith } from "./facts.ts";
import { IdeaPage } from "./IdeaPage.tsx";

const owner = person(["owner"]);
const product = person(["product"]);
const qa = person(["qa"], { id: "p9" });
const alone = person(["owner"], { alone: true });

const at = "2026-03-09T10:00:00Z";
const idea = (part: Partial<Idea> = {}): Idea => ({
  ...inBuild(7),
  title: "Partial refunds",
  problem: "Support can only refund a whole payment.",
  horizon: "now",
  goal: "Faster refunds",
  screensChange: true,
  state: "split",
  cost: 6.2,
  limit: 45,
  ...part,
});

const stage = (key: StageKey, part: Partial<StageRun> = {}): StageRun => ({
  id: `s-${key}`,
  revision: 1,
  createdAt: at,
  updatedAt: at,
  itemKind: "idea",
  itemId: "i7",
  stage: key,
  attempt: 1,
  state: "done",
  strategyKey: "production",
  strategy: {} as StageRun["strategy"],
  reads: [],
  wrote: [],
  sentBack: false,
  ...part,
});

const written = (id: string, part: Partial<Document>) =>
  document(id, { itemKind: "idea", itemId: "i7", ...part });

const asks = (id: string, waits?: string[]): InboxCard => {
  const one = card(id, "i7", waits);
  return {
    ...one,
    item: { ...one.item, kind: "idea" },
    decision: {
      ...one.decision,
      itemKind: "idea",
      question: "Is it worth this price?",
    },
  };
};

let world = made();
let stages: StageRun[];
let documents: Document[];
let entries: ItemEntry[];
let runs: RunRow[];
let why: string | undefined;
let sent: { method: string; path: string; body: Record<string, unknown> }[];
let refuses: ApiError | undefined;

beforeEach(() => {
  localStorage.clear();
  world = made();
  world.server.ideas = [idea()];
  world.server.tickets = [
    ticket(1, { ideaId: "i7", title: "Refund API", state: "ready_for_plan" }),
    ticket(2, { ideaId: "i7", state: "cancelled" }),
    ticket(3, { title: "Of another one" }),
  ];
  world.server.cards = [asks("c1")];
  stages = [
    stage("discovery"),
    stage("prd"),
    stage("map"),
    stage("screens"),
    stage("slicing", { state: "deciding" }),
  ];
  documents = [
    written("d1", { type: "brief" }),
    written("d2", { type: "requirements", version: 2 }),
    written("d3", {
      type: "screen_map",
      screens: [
        { id: "S1", name: "Refund an order", change: "changed", why: "Parts." },
        { id: "S2", name: "Refund status", change: "new", why: "Where it is." },
      ],
    }),
    written("d4", { type: "screen" }),
  ];
  entries = [
    {
      at,
      event: {
        event: {
          number: 1,
          revision: 1,
          at,
          actor: { kind: "person", id: "p2" },
          command: "create",
          object: "idea",
          id: "i7",
        },
      },
    },
    { at, decision: asks("c1").decision },
  ];
  runs = [];
  why = undefined;
  sent = [];
  refuses = undefined;
  const { api } = world.session;
  const read = api.request;
  const request = async (
    path: string,
    init?: { method?: string; body?: Record<string, unknown> },
  ) => {
    if (init?.method && init.method !== "GET") {
      if (refuses) throw refuses;
      sent.push({ method: init.method, path, body: init.body ?? {} });
      return { effect: "done" };
    }
    if (path === "/designs") {
      const row = { rowId: "S1", name: "", state: "signed", screenId: "s1" };
      const item = { itemKind: "idea", itemId: "i7", screens: [row] };
      return { items: [item], screens: [] };
    }
    if (path === "/idea-progress") {
      const one = { ideaId: "i7", yeses: 2, gates: 3, working: runs.length };
      return { ideas: [{ ...one, ...(why && { why }) }], preparing: [] };
    }
    if (path.startsWith("/stage-runs")) return stages;
    if (path.startsWith("/documents?")) return documents;
    if (path.endsWith("/comments") || path.endsWith("/suggestions")) return [];
    if (path.endsWith("/versions"))
      return documents.filter((one) => one.id === path.split("/")[2]);
    if (path.startsWith("/documents/")) {
      const id = path.split("/")[2];
      return {
        ...documents.find((d) => d.id === id),
        content: `# A heading\n\nText of ${id}.`,
      };
    }
    if (path.endsWith("/conversation")) return { entries };
    if (path === "/runs") return { runs, working: 0, apps: [], lastHour: {} };
    return read(path);
  };
  Object.assign(api, { request: request as typeof api.request });
});

async function open(who = owner, query = "") {
  start(`/ideas/IDEA-7${query}`);
  const view = show(
    <SessionContext value={world.session}>
      <IdeaPage />
    </SessionContext>,
    who,
  );
  await wait();
  await wait();
  return view;
}

const text = () => window.document.body.textContent ?? "";
const press = async (name: RegExp | string) => {
  await userEvent.click(screen.getByRole("button", { name }));
  await wait();
};
const more = async () => {
  await press("More actions");
  return screen
    .getAllByRole("menuitem")
    .map((one) => one.textContent?.replace(/app link|no agent.*|out of.*/, ""));
};
const choose = async (name: RegExp) => {
  await userEvent.click(screen.getByRole("menuitem", { name }));
  await wait();
};
const paths = () => sent.map((one) => one.path);

describe("the head and the panel", () => {
  it("say where the idea is", async () => {
    await open();
    screen.getByRole("heading", { level: 1, name: "Partial refunds" });
    for (const words of [
      "IDEA-7",
      "Split into tickets",
      "Some screens",
      "2 of 3 yeses",
      "Needs you · 1",
      "Goal: Faster refunds",
      "$6.20 of $45 spent",
    ]) {
      expect(text()).toContain(words);
    }
    const side = screen.getByRole("complementary", { name: "About this idea" });
    expect(side.textContent).toContain("RequirementsVersion 2 · signed");
    expect(side.textContent).toContain(
      "Split into ticketsPlan and price waits for a yes",
    );
    expect(side.textContent).toContain("1 decision waits for you");
    expect(side.textContent).toContain("Kim Sand wrote this idea.");
    await press("Hide side panel");
    expect(screen.queryByRole("complementary")).toBeNull();
  });

  it("hide money from those who may not see it", async () => {
    await open(product);
    expect(text()).not.toContain("$6.20");
    expect(screen.queryByRole("heading", { name: "Spend" })).toBeNull();
  });

  it("hide the owner and people when working alone", async () => {
    await open(alone);
    expect(text()).not.toContain("Owner");
    expect(screen.queryByRole("heading", { name: "People" })).toBeNull();
  });
});

describe("the tabs", () => {
  it.each([
    ["", "Overview", "Is it worth this price?"],
    ["?tab=conversation", "Conversation", "Kim Sand wrote this idea."],
    ["?tab=requirements", "Requirements", "Text of d2."],
    ["?tab=map", "Screen map", "1 new screen and 1 screen changes"],
    ["?tab=screens", "Screens", "Refund an order"],
    ["?tab=documents", "Documents", "Text of d1."],
    ["?tab=tickets", "Tickets", "Refund API"],
  ])("%s has its own link", async (query, name, words) => {
    await open(owner, query);
    const tab = screen.getByRole("tab", { name: new RegExp(`^${name}`) });
    expect(tab.getAttribute("aria-selected")).toBe("true");
    expect(screen.getAllByRole("tabpanel")[0]?.textContent).toContain(words);
  });

  it("lead from a drawn screen to its picture", async () => {
    await open(owner, "?tab=screens");
    // The second one is not drawn.
    expect(screen.getAllByText("No file yet")).toHaveLength(1);
    await userEvent.click(
      screen.getByRole("button", { name: "Refund an order: Signed" }),
    );
    expect(location.pathname + location.search).toBe(
      "/designs/workspace?file=s1",
    );
  });

  it("change the address, and Back does not step through them", async () => {
    await open();
    const before = history.length;
    const views = screen.getByRole("tablist", { name: "Views of the idea" });
    await userEvent.click(
      within(views).getByRole("tab", { name: "Requirements" }),
    );
    expect(location.search).toBe("?tab=requirements");
    expect(history.length).toBe(before);
  });

  it("show the result of every stage on Overview", async () => {
    await open();
    expect(text()).toContain("Support can only refund a whole payment.");
    const list = screen.getByRole("tablist", { name: "Stages" });
    expect(within(list).getAllByRole("tab")).toHaveLength(5);
    await userEvent.click(within(list).getByRole("tab", { name: "Discovery" }));
    await wait();
    expect(text()).toContain("Text of d1.");
    expect(text()).not.toContain("A heading");
    await userEvent.click(
      within(list).getByRole("tab", { name: "Screen map" }),
    );
    expect(text()).toContain("Refund an order and Refund status.");
    await press("Open the screen map");
    expect(location.search).toBe("?tab=map");
  });

  it("list only the open tickets of this idea", async () => {
    await open(owner, "?tab=tickets");
    const panel = screen.getByRole("tabpanel");
    expect(panel.textContent).toContain("Split into tickets1 ticket");
    expect(panel.textContent).not.toContain("GA-2");
    expect(panel.textContent).not.toContain("Of another one");
    await press("GA-1 Refund API");
    expect(location.pathname).toBe("/tickets/GA-1");
  });

  it("lead from a document to its own place", async () => {
    await open(owner, "?tab=documents");
    await press(/^Requirements\s*v2/);
    await press("Open the requirements");
    expect(location.search).toBe("?tab=requirements");
  });

  it("say what comes when there is nothing yet", async () => {
    world.server.ideas = [idea({ state: "discovery" })];
    delete world.server.ideas[0]?.screensChange;
    world.server.tickets = [];
    world.server.cards = [];
    stages = [stage("discovery", { state: "running" })];
    documents = [];
    for (const [query, words] of [
      ["?tab=requirements", "No requirements yet"],
      ["?tab=map", "No screen map yet"],
      ["?tab=screens", "No screens yet"],
      ["?tab=documents", "No documents yet"],
      ["?tab=tickets", "No tickets"],
      ["", "An agent works on it"],
    ]) {
      const { unmount } = await open(owner, query);
      expect(text()).toContain(words);
      unmount();
    }
    await open(owner, "?tab=requirements");
    await press("Bring your own");
    screen.getByRole("dialog", { name: "Bring your own requirements" });
  });

  it("say that no screens change", async () => {
    world.server.ideas = [idea({ screensChange: false })];
    await open(owner, "?tab=map");
    expect(text()).toContain("No screens change");
    expect(text()).toContain("Not needed: nothing changes on a screen");
  });
});

describe("the conversation", () => {
  it("holds the decision, and sends a question about the idea", async () => {
    await open(owner, "?tab=conversation");
    expect(text()).toContain("Is it worth this price?");
    const box = screen.getByRole("textbox", { name: /^Ask about this idea/ });
    await userEvent.type(box, "Which countries?{Enter}");
    await wait();
    expect(sent).toMatchObject([
      {
        path: "/ideas/i7/messages",
        body: { text: "Which countries?", kind: "question" },
      },
    ]);
  });
});

describe("more actions", () => {
  it("offer each person only what they may do", async () => {
    const all = [
      "Copy link",
      "Edit title and goal",
      "Pause",
      "Archive",
      "Cancel idea",
    ];
    const first = await open();
    expect(await more()).toEqual(all);
    first.unmount();
    await open(qa);
    expect(await more()).toEqual(["Copy link"]);
  });

  it("name what a cancel stops, and offer the way back", async () => {
    runs = [
      run("j1", { itemKind: "idea", itemId: "i7" }),
      run("j2", { itemId: "t1" }),
      run("j3", { itemId: "t3" }),
    ];
    await open();
    await more();
    await choose(/Cancel idea/);
    const dialog = screen.getByRole("dialog", { name: "Cancel IDEA-7?" });
    expect(dialog.textContent).toContain(
      "2 agents stop, 1 ticket closes and 1 decision leaves Inbox. The requirements, screens and decisions are kept, and you can reopen it.",
    );
    expect(sent).toEqual([]);
    await userEvent.type(within(dialog).getByRole("textbox"), "Too early");
    await press("Cancel the idea");
    expect(sent).toMatchObject([
      {
        path: "/commands/cancel",
        body: { itemKind: "idea", itemId: "i7", reason: "Too early" },
      },
    ]);
    await press("Undo");
    expect(paths()).toEqual(["/commands/cancel", "/commands/reopen"]);
  });

  it("make a product of a finished prototype", async () => {
    const code = { repositoryId: "r1", branch: "GA-1", commit: "c1" };
    const finished = (merged: boolean) => {
      world.server.ideas = [idea({ state: "done" })];
      world.server.tickets = [
        ticket(1, {
          ideaId: "i7",
          state: "ready_to_release",
          repositories: [{ ...code, merged }],
        }),
      ];
    };
    finished(true);
    const first = await open();
    expect((await more()).join()).not.toContain("Make it a product");
    first.unmount();
    finished(false);
    await open();
    await more();
    await choose(/Make it a product/);
    const dialog = screen.getByRole("dialog", {
      name: "Make IDEA-7 a product?",
    });
    // Only what goes into main can be chosen.
    expect(
      within(dialog)
        .getAllByRole("radio")
        .map((one) => (one as HTMLButtonElement).value),
    ).toEqual(["production", "mvp"]);
    await userEvent.click(
      within(dialog).getByRole("radio", { name: /Production/ }),
    );
    refuses = new ApiError(
      "wrong_step",
      "This is becoming a product already, with IDEA-8.",
    );
    await press("Make it a product");
    expect(dialog.textContent).toContain("already, with IDEA-8");
    refuses = undefined;
    await press("Make it a product");
    expect(sent).toMatchObject([
      {
        path: "/commands/promote",
        body: { itemKind: "idea", itemId: "i7", strategy: "production" },
      },
    ]);
  });

  it("keep the question open when a cancel is refused", async () => {
    await open();
    await more();
    await choose(/Cancel idea/);
    refuses = new ApiError("wrong_step", "The merge has started.");
    await press("Cancel the idea");
    expect(screen.getByRole("dialog").textContent).toContain(
      "The merge has started.",
    );
  });

  it("pause and archive, each with a way back", async () => {
    await open();
    await more();
    await choose(/Pause/);
    await press("Undo");
    await more();
    await choose(/Archive/);
    await press("Undo");
    expect(sent.map((one) => [one.path, one.body.archived])).toEqual([
      ["/commands/pause", undefined],
      ["/commands/continue", undefined],
      ["/commands/archive", true],
      ["/commands/archive", false],
    ]);
  });

  it("edit the title, the goal and when", async () => {
    await open();
    await more();
    await choose(/Edit title/);
    const title = screen.getByRole("textbox", { name: "Title" });
    await userEvent.clear(title);
    await press("Save");
    expect(text()).toContain("Write a title.");
    await userEvent.type(title, "Refunds in parts");
    await press("Save");
    expect(sent).toMatchObject([
      {
        method: "PATCH",
        path: "/ideas/i7",
        body: {
          title: "Refunds in parts",
          goal: "Faster refunds",
          horizon: "now",
          revision: 1,
        },
      },
    ]);
  });
});

describe("an idea on which nothing goes on", () => {
  it("was cancelled, says why and can be opened again", async () => {
    world.server.ideas = [idea({ state: "cancelled" })];
    why = "Too early";
    await open();
    expect(text()).toContain("This idea was cancelled");
    expect(text()).toContain("Too early");
    await press("Reopen idea");
    expect(paths()).toEqual(["/commands/reopen"]);
  });

  it("is archived, and can be brought back", async () => {
    world.server.ideas = [idea({ state: "archived" })];
    await open();
    expect(text()).toContain("Work on it goes on.");
    await press("Bring it back");
    expect(sent[0]?.body).toMatchObject({ ideaId: "i7", archived: false });
  });

  it("is paused, and goes on", async () => {
    world.server.ideas = [
      idea({ flags: [{ kind: "paused", reason: "Paused", clearedBy: {} }] }),
    ];
    await open();
    expect(text()).toContain("This idea is paused");
    await press("Continue");
    expect(paths()).toEqual(["/commands/continue"]);
  });
});

it("leads from an answer to the suggestions it made", async () => {
  entries = [
    {
      at,
      message: {
        id: "m1",
        revision: 1,
        chatId: "ch",
        text: "I suggested a change in the text.",
        suggested: 1,
      },
    } as unknown as ItemEntry,
  ];
  await open(owner, "?tab=conversation");
  await press("Show it in the text");
  expect(window.location.search).toBe("?tab=requirements&show=suggestion");
});

describe("requirements that an agent writes", () => {
  const draft = { text: "## Goal\n\nPay later", section: "Checks" };
  const writing = (part: Partial<StageRun> = {}) => {
    stages = [
      stage("discovery"),
      stage("prd", { state: "running", draft, ...part }),
    ];
  };
  beforeEach(() => {
    world.server.cards = [];
    writing();
  });

  it("can be read as far as they are, stopped and gone on with", async () => {
    documents = [written("d1", { type: "brief" })];
    await open(owner, "?tab=requirements");
    expect(text()).toContain("Pay later");
    expect(text()).toContain("The agent writes “Checks” now.");
    await press("Stop writing");
    expect(paths()).toEqual(["/commands/pause"]);
    cleanup();
    world.server.ideas = [
      idea({ flags: [{ kind: "paused", reason: "Paused", clearedBy: {} }] }),
    ];
    await open(owner, "?tab=requirements");
    expect(text()).toContain("Pay later");
    await press("Go on writing");
    expect(paths().at(-1)).toBe("/commands/continue");
  });

  it("the last whole version stays in reach", async () => {
    documents = [written("d2", { type: "requirements", version: 2 })];
    await open(owner, "?tab=requirements");
    await press("Show v2");
    expect(text()).not.toContain("The agent writes");
    await press("Show what is being written");
    expect(text()).toContain("The agent writes “Checks” now.");
  });

  it("nothing of a run that was sent back is shown", async () => {
    writing({ sentBack: true });
    documents = [];
    await open(owner, "?tab=requirements");
    expect(text()).not.toContain("Pay later");
  });
});

describe("who may only look", () => {
  it("reads who can change it, and asks the owner", async () => {
    await open(qa);
    expect(text()).toContain(
      "You can view this idea. Robin Vale can change it.",
    );
    await press("Ask Robin Vale");
    await press("Send");
    expect(text()).toContain("Say what should change.");
    await userEvent.type(
      within(screen.getByRole("dialog")).getByRole("textbox"),
      "Add France",
    );
    await press("Send");
    expect(sent).toMatchObject([
      {
        path: "/ideas/i7/messages",
        body: { text: "Add France", kind: "to_owner" },
      },
    ]);
    expect(text()).toContain("Sent to Robin Vale.");
  });

  it("is not told so when they own it", async () => {
    await open(product);
    expect(text()).not.toContain("You can view this idea.");
  });
});

describe("an idea that cannot be shown", () => {
  it("does not exist, or is still a draft", async () => {
    world.server.ideas = [];
    const first = await open();
    expect(text()).toContain("There is no idea IDEA-7, or you cannot see it.");
    first.unmount();
    world.server.ideas = [idea({ state: "draft" })];
    await open();
    expect(text()).toContain("This is still your draft");
  });

  it("did not come, and is asked for again", async () => {
    world.server.down = true;
    await open();
    expect(text()).toContain("The server does not answer.");
    world.server.down = false;
    await press("Try again");
    await wait();
    screen.getByRole("heading", { level: 1, name: "Partial refunds" });
  });
});

describe("the facts", () => {
  const states = (one: Idea, all = stages, cards: InboxCard[] = []) =>
    stagesOf(one, all, documents, cards).map((s) => `${s.state}: ${s.line}`);

  it("take the last attempt of a stage", () => {
    const again = stage("prd", { attempt: 2, state: "running" });
    expect(states(idea(), [stage("discovery"), again, stage("prd")])).toEqual([
      "done: Version 1 · signed",
      "now: An agent works on it",
      "next: Next",
      "next: Next",
      "next: Next",
    ]);
  });

  it("let only what is not signed wait for a yes", () => {
    const waits = asks("c1");
    waits.decision.kind = "what";
    documents = [
      written("d1", { type: "brief" }),
      written("d2", { type: "requirements", state: "in_review" }),
    ];
    const run = stage("prd", { state: "deciding" });
    expect(
      states(
        idea({ state: "requirements" }),
        [stage("discovery"), run],
        [waits],
      ).slice(0, 2),
    ).toEqual(["done: Version 1 · signed", "now: What waits for a yes"]);
  });

  it("leave out what nobody asked for", () => {
    expect(
      states(idea({ until: "what" }), [stage("discovery"), stage("prd")]).slice(
        2,
      ),
    ).toEqual([
      "off: Not asked for",
      "off: Not asked for",
      "off: Not asked for",
    ]);
  });

  it("find the first words of a text", () => {
    expect(firstWords("# Title\n\n| a |\n\nFirst.\n\nSecond.")).toBe("First.");
    expect(firstWords("# Title")).toBeUndefined();
    expect(firstWords("word ".repeat(200))?.length).toBeLessThan(425);
  });

  it("do not count what is in main among what stops", () => {
    const merged = ticket(4, {
      ideaId: "i7",
      state: "ready_to_release",
      repositories: [{ repositoryId: "r", branch: "b", merged: true }],
    });
    expect(stopsWith(idea(), [], [merged], [])).toBe("Nothing is running");
  });
});
