// @vitest-environment jsdom
import type { RunDetail, RunRow } from "@asmodeus/contracts";
import { act, screen, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../../../app/api.ts";
import { person, start } from "../../../app/testserver.ts";
import { type Session, SessionContext } from "../../../lib/session.ts";
import { server as made } from "../../../parts/decision/testing.ts";
import { frame, show, wait } from "../../../parts/harness.tsx";
import { card, idea, ticket } from "../../tickets/testing.ts";
import { run, task } from "../../tickets/ticket/testing.ts";
import { Running } from "../Running.tsx";

const lead = person(["lead"]);
const developer = person(["developer"]);

const at = "2026-03-09T10:00:00Z";
const commit = "9f8e7d6c5b4a";

let row: RunRow;
let detail: RunDetail;
let world: ReturnType<typeof made>["world"];
let session: Session;
/** What was written past the outbox. */
let posted: { path: string; body: unknown }[];
let refuses: ApiError | undefined;

/** A field that is given as undefined is one that the server leaves out. */
type Part = { [Key in keyof RunRow]?: RunRow[Key] | undefined };

function give(part: Part = {}, more: Partial<RunDetail> = {}) {
  row = run("j1", {
    taskId: "k3",
    taskNumber: "GA-1-BE.T3",
    personId: "p1",
    provider: "claude",
    model: "claude-sonnet-5-5",
    doing: "Writing the service",
    tokens: 182_000,
    usd: 0.92,
    ...(part as Partial<RunRow>),
  });
  detail = {
    run: row,
    checkpoints: [
      {
        id: "c1",
        jobId: "j1",
        number: 3,
        at,
        repositoryId: "repo1",
        commit,
        files: [{ path: "src/refunds/service.ts", added: 4, removed: 0 }],
      } as unknown as RunDetail["checkpoints"][number],
    ],
    moments: [{ at, kind: "started", text: "It started." }],
    told: ["Refund rules", "Ledger agreement"],
    earlier: [],
    ...more,
  };
  world.answers["/runs/j1"] = detail;
  world.answers["/runs"] = {
    runs: [row],
    working: row.state === "working" ? 1 : 0,
    apps: [],
    lastHour: { priceNotKnown: false },
  };
}

beforeEach(() => {
  start("/running");
  const built = made();
  world = built.world;
  posted = [];
  refuses = undefined;
  const read = built.session.api.request;
  session = {
    ...built.session,
    api: {
      request: async (
        path: string,
        how?: { method?: string; body?: unknown },
      ) => {
        if (how?.method && how.method !== "GET") {
          if (refuses) throw refuses;
          posted.push({ path, body: how.body });
          return {};
        }
        return read(path);
      },
    } as unknown as Session["api"],
  };
  Object.assign(world.answers, {
    "/tickets": [ticket(1, { ownerId: "p1" })],
    "/tasks": [task(3, { id: "k3", state: "working" })],
    "/ideas": [],
    "/apps": [{ id: "a1", name: "Green Apples", key: "GA", strategy: "mvp" }],
    "/inbox": { cards: [], news: [] },
  });
  give();
});
afterEach(() => vi.useRealTimers());

async function open(who = lead, linked = true) {
  if (linked) history.replaceState(null, "", "/running?run=j1");
  const view = show(
    <SessionContext value={session}>
      <Running />
    </SessionContext>,
    who,
  );
  await wait();
  await wait();
  return view;
}

const panel = () => screen.getByRole("complementary", { name: "Live run" });
const inPanel = () => within(panel());
const buttons = () =>
  inPanel()
    .queryAllByRole("button")
    .map((b) => b.getAttribute("aria-label") ?? b.textContent);
const press = async (name: string | RegExp) => {
  await userEvent.click(inPanel().getByRole("button", { name }));
  await wait();
};
const sent = () => world.sent.map((s) => [s.path, s.body]);
const technical = () =>
  localStorage.setItem(
    "asmodeus.prefs.p1",
    JSON.stringify({ technical: true }),
  );

describe("what a run shows", () => {
  it("has state, checkpoints, activity, files, briefing and cost", async () => {
    await open();
    const text = panel().textContent;
    for (const words of [
      "Working",
      "Backend 3",
      "GA-1 · Ticket 1 · Claude Code · Sonnet 5.5 · This computer",
      "Checkpoint 3 · working on the next",
      "It started.",
      "Writing the service",
      "What it changed1 file so far",
      "2 entries from Knowledge and the ticket",
      "182,000 tokens",
      "$0.92 so far",
    ]) {
      expect(text).toContain(words);
    }
    await press("See the changes");
    expect(frame.address).toBe("/tickets/GA-1?tab=changes");
  });

  it("opens the task from what it was told", async () => {
    await open();
    await press("Open the task");
    expect(frame.address).toBe("/tickets/GA-1?tab=graph&task=GA-1-BE.T3");
  });

  it("never says $0 for a price that is not known", async () => {
    give({ usd: undefined, priceNotKnown: true });
    await open();
    expect(panel().textContent).toContain("price not known");
    expect(panel().textContent).not.toContain("$");
  });

  it("says no cost to who may not see it", async () => {
    await open(developer);
    expect(panel().textContent).not.toContain("$");
  });

  it("shows no path or commit without technical details", async () => {
    await open();
    expect(panel().textContent).not.toMatch(/src\/|service\.ts|9f8e7d/);
    expect(panel().textContent).not.toContain("GA-1-BE.T3");
  });

  it("shows the number and the commit with technical details", async () => {
    technical();
    await open();
    expect(panel().textContent).toContain("GA-1-BE.T3");
    expect(panel().textContent).toContain("9f8e7d6");
  });

  it("shows live what the agent says, thinks and runs", async () => {
    world.answers["/jobs/j1/steps"] = {
      steps: [
        { number: 1, kind: "thinking", text: "Cents or euros?" },
        { number: 2, kind: "text", text: "I check the **amount**." },
        { number: 3, kind: "command", text: "npm test", output: "2 passed" },
        { number: 4, kind: "file", text: "src/a.ts" },
      ].map((one) => ({ ...one, delivery: 1, at: "2026-03-09T10:00:00Z" })),
      more: false,
    };
    give({ doing: "Runs npm ci" });
    await open();
    const work = inPanel().getByRole("region", { name: "What the agent does" });
    expect(work.querySelector("strong")?.textContent).toBe("amount");
    for (const part of ["npm test", "src/a.ts", "Runs npm ci"])
      expect(work.textContent).toContain(part);
    const folds = [...work.querySelectorAll("details")];
    expect(folds.map((one) => one.open)).toEqual([false, false]);
    expect(folds[0]?.textContent).toContain("Cents or euros?");
    expect(folds[1]?.textContent).toContain("2 passed");
  });

  it("leaves out what it was told when that is nothing", async () => {
    give({}, { told: [] });
    await open();
    expect(panel().textContent).not.toContain("What it was told");
    expect(panel().textContent).not.toContain("0 entries");
  });

  it("knows nothing of computers when working alone", async () => {
    await open(person(["owner"], { alone: true }));
    expect(panel().textContent).not.toMatch(/computer/);
  });

  it("puts loaded text on the page as text only", async () => {
    give(
      {},
      { moments: [{ at, kind: "message", text: "<img src=x onerror=1>" }] },
    );
    await open();
    expect(panel().querySelector("img")).toBeNull();
    expect(panel().textContent).toContain("<img src=x");
  });
});

describe("the buttons", () => {
  it("pauses and continues the task", async () => {
    await open();
    expect(buttons()).toContain("Take over");
    await press("Pause");
    expect(sent()).toEqual([
      ["/commands/pause", { itemKind: "task", itemId: "k3" }],
    ]);
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    await wait();
    expect(sent().at(-1)?.[0]).toBe("/commands/continue");
  });

  it("asks before it stops, and stops the task", async () => {
    await open();
    await press("Stop");
    const ask = within(screen.getByRole("alertdialog"));
    ask.getByText(/Files and checkpoints are kept, so it can start again/);
    expect(world.sent).toEqual([]);
    await userEvent.click(ask.getByRole("button", { name: "Stop the run" }));
    await wait();
    expect(sent()).toEqual([
      ["/commands/cancel", { itemKind: "task", itemId: "k3" }],
    ]);
  });

  it("has no Stop without a task, and pauses the ticket then", async () => {
    give({ taskId: undefined, taskNumber: undefined, stage: "plan" });
    await open();
    expect(buttons()).not.toContain("Stop");
    await press("Pause");
    expect(sent()).toEqual([
      ["/commands/pause", { itemKind: "ticket", itemId: "t1" }],
    ]);
  });

  it("starts a stopped task again", async () => {
    give({ state: "stopped", because: "It was stopped." });
    world.answers["/tasks"] = [task(3, { id: "k3", state: "stopped" })];
    await open();
    expect(panel().textContent).toContain(
      "This agent has stopped, so nobody reads a message now. Press Start again first.",
    );
    await press("Start again");
    expect(sent()).toEqual([
      ["/commands/continue", { itemKind: "task", itemId: "k3" }],
    ]);
  });

  it("continues the ticket when the pause is there", async () => {
    give({ state: "paused", because: "Paused" });
    world.answers["/tickets"] = [
      ticket(1, {
        flags: [{ kind: "paused", reason: "Paused", clearedBy: {} }],
      }),
    ];
    await open();
    expect(panel().textContent).toContain("The whole ticket is paused.");
    expect(buttons()).not.toContain("Continue");
    await press("Continue the ticket");
    expect(sent()).toEqual([
      ["/commands/continue", { itemKind: "ticket", itemId: "t1" }],
    ]);
  });

  it("continues the idea when the pause is there", async () => {
    give({ state: "paused", because: "Paused" });
    world.answers["/tickets"] = [ticket(1, { ideaId: "i7" })];
    world.answers["/ideas"] = [
      {
        ...idea(7),
        flags: [{ kind: "paused", reason: "Paused", clearedBy: {} }],
      },
    ];
    await open();
    await press("Continue the idea");
    expect(sent()).toEqual([
      ["/commands/continue", { itemKind: "idea", itemId: "i7" }],
    ]);
  });

  it.each([
    [lead, true],
    [developer, false],
  ])("offers Continue all only with the right for it", async (who, may) => {
    give({ state: "paused", because: "All agents are paused." });
    const list = world.answers["/runs"] as Record<string, unknown>;
    list.allPaused = { personId: "p2", at };
    await open(who);
    expect(panel().textContent).toContain("All agents are paused.");
    expect(buttons()).not.toContain("Continue");
    expect(buttons().includes("Continue all")).toBe(may);
  });

  it("gives who may not steer only the question to its owner", async () => {
    give({ personId: "p2", maySteer: false, mayTakeOver: false });
    await open(developer);
    expect(buttons()).toEqual([
      "Hide the run panel",
      "GA-1 · Ticket 1",
      "Ask Kim",
      "Open the full log",
      "See the changes",
      "Open the task",
    ]);
    expect(panel().textContent).toContain(
      "Runs on Kim's computer with Kim's account. Only Kim,",
    );
    expect(inPanel().queryByRole("textbox")).toBeNull();
  });

  it("hands a run to another model, and says what moves along", async () => {
    world.answers["/jobs/j1/hand-off"] = {
      now: { provider: "claude", model: "sonnet" },
      keepsConversation: true,
      models: [
        { provider: "codex", model: "gpt", sizes: ["standard"] },
        {
          provider: "claude",
          model: "claude-haiku-5-5",
          sizes: ["small"],
          smaller: true,
        },
        { provider: "claude", model: "sonnet", sizes: ["standard"] },
      ],
    };
    give({ mayHandOff: true });
    await open();
    await press("Hand off");
    const menu = screen.getByRole("menu");
    expect(menu.textContent).toContain(
      "Same provider. The conversation goes alongClaude Code · Haiku 5.5",
    );
    expect(menu.textContent).toContain(
      "Another provider. It starts from a summaryCodex · gpt",
    );
    expect(
      within(menu)
        .getByRole("menuitem", { name: /sonnet/ })
        .getAttribute("aria-disabled"),
    ).toBe("true");
    await userEvent.click(
      within(menu).getByRole("menuitem", { name: /Codex · gpt/ }),
    );
    const dialog = screen.getByRole("alertdialog");
    expect(dialog.textContent).toContain(
      "a summary with the open steps move along",
    );
    expect(sent()).toEqual([]);
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Hand off" }),
    );
    await wait();
    expect(sent()).toEqual([
      [
        "/commands/hand-off",
        { jobId: "j1", choice: { provider: "codex", model: "gpt" } },
      ],
    ]);
  });

  it("says why nothing can be chosen", async () => {
    world.answers["/jobs/j1/hand-off"] = {
      keepsConversation: false,
      models: [],
    };
    give({ mayHandOff: true });
    await open();
    const button = inPanel().getByRole("button", { name: "Hand off" });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    expect(button.title).toBe("No other model is ready on your computer.");
  });

  it("opens the full log below the activity", async () => {
    await open();
    await press("Open the full log");
    expect(frame.address).toBe("/running/j1");
  });

  it("asks the owner once, also with the right to stop", async () => {
    give({ personId: "p2", maySteer: false, mayTakeOver: false });
    await open(lead);
    expect(buttons()).toContain("Stop");
    await press("Ask Kim");
    expect(sent()).toEqual([["/commands/ask-owner", { jobId: "j1" }]]);
    expect(
      inPanel().getByRole<HTMLButtonElement>("button", { name: "Asked Kim" })
        .disabled,
    ).toBe(true);
  });

  it("says why a command was refused", async () => {
    world.reply = async () => {
      throw new ApiError("wrong_step", "This task is “Done”.");
    };
    await open();
    await press("Pause");
    expect(inPanel().getByRole("alert").textContent).toBe(
      "This task is “Done”.",
    );
  });
});

describe("a run that waits for a person", () => {
  const stuck = (waits: string[]) => {
    give({
      state: "stuck",
      because: "It failed three times. Try again?",
      decisionId: "d1",
    });
    const made = card("d1", "t1", waits);
    made.decision.kind = "stuck";
    made.decision.question = "It failed three times. Try again?";
    made.decision.mayDecide = ["developer"];
    world.answers["/inbox"] = { cards: [made], news: [] };
    world.answers["/decisions"] = [made.decision];
  };

  it("is decided in the panel", async () => {
    stuck(["p1"]);
    await open(developer);
    inPanel().getByRole("heading", {
      name: "It failed three times. Try again?",
    });
    await press(/^Try again/);
    expect(sent()).toEqual([
      [
        "/commands/decide",
        expect.objectContaining({ decisionId: "d1", answer: "yes" }),
      ],
    ]);
  });

  it("says so when somebody else decided first", async () => {
    stuck(["p1"]);
    world.reply = async () => {
      throw new ApiError("out_of_date", "This was decided already.");
    };
    await open(developer);
    await press(/^Try again/);
    expect(panel().textContent).toContain("This was decided already.");
  });

  it("shows others who it waits for, without answers", async () => {
    stuck(["p2"]);
    await open(developer);
    expect(panel().textContent).toContain("Kim");
    expect(inPanel().queryByRole("button", { name: /^Try again/ })).toBeNull();
  });
});

describe("a message to the agent", () => {
  const box = () =>
    inPanel().getByRole<HTMLTextAreaElement>("textbox", {
      name: "Message this agent",
    });

  it("is sent to the job", async () => {
    await open();
    await userEvent.type(box(), "Keep the old name{Enter}");
    await wait();
    expect(posted).toEqual([
      { path: "/jobs/j1/messages", body: { text: "Keep the old name" } },
    ]);
    expect(box().value).toBe("");
    screen.getByText("Sent. The agent reads it at its next checkpoint.");
  });

  it("stops the agent for now while the box is empty", async () => {
    await open();
    await userEvent.click(
      inPanel().getByRole("button", { name: "Stop for now" }),
    );
    await wait();
    expect(sent()).toEqual([
      ["/commands/pause", { itemKind: "task", itemId: "k3" }],
    ]);
  });

  it("stays when the server refuses", async () => {
    refuses = new ApiError("wrong_step", "This agent is not working.");
    await open();
    await userEvent.type(box(), "Stay{Enter}");
    await wait();
    expect(box().value).toBe("Stay");
    expect(panel().textContent).toContain("This agent is not working.");
  });

  it.each(["stuck", "waiting"] as const)(
    "is not offered to a %s agent, which waits for the answer",
    async (state) => {
      give({ state, decisionId: "d1", because: "Try again?" });
      await open();
      expect(inPanel().queryByRole("textbox")).toBeNull();
      expect(panel().textContent).toContain(
        "This agent waits for the answer above, so it takes no message now.",
      );
    },
  );

  it("is not offered to a paused agent", async () => {
    give({ state: "paused" });
    await open();
    expect(inPanel().queryByRole("textbox")).toBeNull();
    expect(panel().textContent).toContain("so nobody reads a message now");
  });
});

describe("states", () => {
  it.each([
    ["interrupted", "It goes on when its computer is back."],
    ["waiting_to_start", ""],
    ["finished", ""],
  ] as const)("shows %s", async (state, because) => {
    give({ state, because: because || undefined });
    await open();
    expect(panel().textContent).toContain(because);
  });

  it("says that the person has it, and offers to hand back", async () => {
    give({
      state: "with_person",
      mayTakeOver: false,
      byHand: {
        personId: "p1",
        since: new Date().toISOString(),
        state: "open",
        where: "editor",
        opens: 1,
        files: [],
      },
    });
    await open();
    expect(panel().textContent).toContain("With you");
    expect(panel().textContent).toContain("You have this task.");
    expect(buttons()).toContain("Hand back");
    expect(buttons()).not.toContain("Stop");
  });

  it("still says what a handed back task waits for", async () => {
    give({
      state: "waiting",
      mayTakeOver: false,
      byHand: {
        personId: "p1",
        since: at,
        state: "waits_for_yes",
        where: "editor",
        opens: 1,
        files: [],
      },
    });
    await open();
    expect(panel().textContent).toContain(
      "Handed back. It goes on after a yes to the protected file.",
    );
  });

  it("says Finished by you", async () => {
    give({
      state: "finished",
      byHand: {
        personId: "p1",
        since: at,
        state: "finished",
        where: "editor",
        opens: 1,
        files: [],
      },
    });
    await open();
    expect(panel().textContent).toContain("Finished by you");
  });

  it("says that the first work waits for a yes", async () => {
    give({ state: "waiting_to_start" });
    world.answers["/apps/a1/first-work"] = {
      needed: true,
      work: [],
      tools: [],
    };
    await open();
    expect(panel().textContent).toContain("Waits for your yes");
  });

  it("is loading, then says why it did not load", async () => {
    world.broken.add("/runs/j1");
    await open();
    inPanel().getByText("This run cannot be shown");
    world.broken.clear();
    await press("Try again");
    expect(panel().textContent).toContain("Backend 3");
  });

  it("says that it shows what was loaded last when offline", async () => {
    session = { ...session, connection: { state: "offline" } as never };
    await open();
    expect(panel().textContent).toContain("You see what was loaded last.");
  });

  it("loads again only while the agent works", async () => {
    vi.useFakeTimers();
    const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
    const count = () =>
      world.asked.filter((path) => path === "/runs/j1").length;
    history.replaceState(null, "", "/running?run=j1");
    show(
      <SessionContext value={session}>
        <Running />
      </SessionContext>,
      lead,
    );
    await pass(10);
    expect(count()).toBe(1);
    await pass(5000);
    expect(count()).toBe(2);
    give({ state: "paused" });
    await pass(5000);
    const after = count();
    await pass(20_000);
    expect(count()).toBe(after);
  });
});

describe("opening and closing", () => {
  const rowButton = () =>
    screen.getByRole<HTMLButtonElement>("button", { name: "Backend 3" });

  it("opens by click, has an address, and gives the focus back", async () => {
    await open(lead, false);
    expect(screen.queryByRole("complementary")).toBeNull();
    await userEvent.click(rowButton());
    await wait();
    expect(frame.address).toBe("/running?run=j1");
    expect(document.activeElement).toBe(panel());
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("complementary")).toBeNull();
    expect(frame.address).toBe("/running");
    expect(document.activeElement).toBe(rowButton());
  });

  it("opens by keyboard", async () => {
    await open(lead, false);
    rowButton().focus();
    await userEvent.keyboard("{Enter}");
    await wait();
    await userEvent.click(
      inPanel().getByRole("button", { name: "Hide the run panel" }),
    );
    expect(document.activeElement).toBe(rowButton());
  });

  it("leaves Escape to a dialog", async () => {
    await open();
    await press("Stop");
    await userEvent.keyboard("{Escape}");
    await wait();
    panel();
  });

  it("stays when the list is loaded again", async () => {
    await open();
    const before = panel();
    await userEvent.click(screen.getByRole("radio", { name: "Mine" }));
    await wait();
    expect(panel()).toBe(before);
  });
});
