// @vitest-environment jsdom
import type { RunDetail, RunRow, RunStep } from "@asmodeus/contracts";
import { act, screen, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { useMemo, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../../../app/api.ts";
import { pageAt } from "../../../app/pages.ts";
import { person, start } from "../../../app/testserver.ts";
import type { Connection } from "../../../lib/connection.ts";
import { type Session, SessionContext } from "../../../lib/session.ts";
import { server as made } from "../../../parts/decision/testing.ts";
import { frame, show, wait } from "../../../parts/harness.tsx";
import { ticket } from "../../tickets/testing.ts";
import { run, task } from "../../tickets/ticket/testing.ts";
import { RunLog } from "./RunLog.tsx";

const lead = person(["lead"]);
const developer = person(["developer"]);

const at = (minute: number) =>
  `2026-03-09T10:${String(minute).padStart(2, "0")}:00Z`;

let row: RunRow;
let detail: RunDetail;
let steps: RunStep[];
let world: ReturnType<typeof made>["world"];
let session: Session;
/** Steps of one page of the server. */
let pageSize: number;
/** Set when the steps cannot be read. */
let away: ApiError | undefined;
let logDeleted: boolean;

type Part = { [Key in keyof RunRow]?: RunRow[Key] | undefined };

const step = (
  number: number,
  kind: RunStep["kind"],
  text: string,
  more: Partial<RunStep> = {},
): RunStep => ({ number, delivery: 1, at: at(number), kind, text, ...more });

const usual = () => [
  step(1, "text", "I will check the amount first."),
  step(2, "file", "src/refunds/service.ts"),
  step(3, "checkpoint", "The work was saved."),
  step(4, "command", "npm test", {
    output: "\x1b[31m1 failed\x1b[0m\n<img src=x onerror=alert(1)>",
    failed: true,
    seconds: 14,
  }),
  step(5, "connection", "The server could not be reached for 40 seconds."),
];

function give(part: Part = {}, more: Partial<RunDetail> = {}) {
  row = run("j1", {
    taskId: "k3",
    taskNumber: "GA-1-BE.T3",
    personId: "p1",
    provider: "claude",
    model: "claude-sonnet-5-5",
    doing: "Runs npm run lint",
    tokens: 41_000,
    usd: 0.92,
    ...(part as Partial<RunRow>),
  });
  detail = {
    run: row,
    startedAt: at(0),
    checkpoints: [
      {
        id: "c1",
        jobId: "j1",
        number: 1,
        at: at(3),
        repositoryId: "repo1",
        commit: "9f8e7d6c5b4a",
        files: [{ path: "src/refunds/service.ts", added: 4, removed: 0 }],
      } as unknown as RunDetail["checkpoints"][number],
    ],
    moments: [
      { at: at(0), kind: "started", text: "It started." },
      { at: at(3), kind: "checkpoint", text: "Its work was saved." },
    ],
    told: [],
    earlier: [],
    ...more,
  };
  world.answers["/runs/j1"] = detail;
  world.answers["/runs"] = {
    runs: [row],
    working: 1,
    apps: [],
    lastHour: { priceNotKnown: false },
  };
}

beforeEach(() => {
  localStorage.clear();
  start("/running/j1");
  const built = made();
  world = built.world;
  pageSize = 1000;
  away = undefined;
  logDeleted = false;
  steps = usual();
  const read = built.session.api.request;
  session = {
    ...built.session,
    api: {
      request: async (path: string) => {
        const after = /^\/jobs\/[^/]+\/steps\?after=(\d+)$/.exec(path)?.[1];
        if (after === undefined) return read(path);
        world.asked.push(path);
        if (away) throw away;
        const left = steps.filter((one) => one.number > Number(after));
        return {
          steps: left.slice(0, pageSize),
          more: left.length > pageSize,
          ...(logDeleted && { deleted: true }),
        };
      },
    } as unknown as Session["api"],
  };
  Object.assign(world.answers, {
    "/tickets": [ticket(1, { ownerId: "p1" })],
    "/tasks": [task(3, { id: "k3", state: "working" })],
    "/ideas": [],
    "/inbox": { cards: [], news: [] },
  });
  give();
});
afterEach(() => {
  vi.useRealTimers();
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    value: "visible",
  });
});

const technicalFor = (id: string) =>
  localStorage.setItem(
    `asmodeus.prefs.${id}`,
    JSON.stringify({ technical: true }),
  );

let connect: (state: Connection["state"]) => Promise<void>;

function Page({ first }: { first: Connection["state"] }) {
  const [state, setState] = useState(first);
  connect = async (next) => {
    act(() => setState(next));
    await wait(30);
  };
  const value = useMemo(() => ({ ...session, connection: { state } }), [state]);
  return (
    <SessionContext value={value}>
      <RunLog />
    </SessionContext>
  );
}

async function open(who = lead, state: Connection["state"] = "online") {
  const view = show(<Page first={state} />, who);
  await wait(30);
  return view;
}

const log = () => screen.getByRole("region", { name: "Log" });
const lines = () =>
  within(log())
    .queryAllByRole("listitem")
    .map((one) => one.textContent ?? "");
const press = async (name: string | RegExp) => {
  await userEvent.click(screen.getByRole("button", { name }));
  await wait();
};
const asked = () => world.asked.filter((path) => path.includes("/steps"));

describe("the main moments", () => {
  it("is the page of one run", () => {
    expect(pageAt("/running/j1")?.item).toBe("j1");
    expect(pageAt("/running")?.item).toBeUndefined();
  });

  it("show alone when a person wants only them", async () => {
    await open();
    const all = lines().join("|");
    expect(all).toContain("I will check the amount first.");
    expect(all).toContain("src/refunds/service.ts");
    expect(all).toContain("npm test");
    expect(all).toContain("Failed · 14 s");
    // The checkpoint stands once.
    expect(all.match(/the work was saved/g)).toHaveLength(1);
    await press("Show only the main moments");
    screen.getByText("The main moments, in plain words.", { exact: false });
    expect(lines().join("|")).toContain("It started.");
    expect(lines().join("|")).toContain("Checkpoint 1: the work was saved");
    expect(lines().join("|")).not.toContain("npm test");
    await press("Show every step");
    expect(lines().join("|")).toContain("npm test");
  });

  it("have what the agent thought folded, and its answer for the app", async () => {
    steps = [
      step(1, "thinking", "The amount is in cents."),
      step(2, "text", 'I **fixed** it.\n\n```json\n{"done":[]}\n```'),
    ];
    await open();
    expect(lines().join("|")).toContain("Thought about it");
    expect(lines().join("|")).not.toContain("in cents");
    expect(lines().join("|")).not.toContain('{"done"');
    expect(log().querySelector("strong")?.textContent).toBe("fixed");
    await userEvent.click(
      within(log()).getByText("Thinking", { selector: "summary" }),
    );
    await wait();
    expect(log().querySelector("pre")?.textContent).toBe(
      "The amount is in cents.",
    );
  });

  it("say what a person wrote, and whether the agent has read it", async () => {
    const message = { personId: "p1", text: "Use euros.", time: at(2) };
    give(
      {},
      {
        moments: [
          { at: at(2), kind: "message", text: "Kim wrote.", message },
          {
            at: at(3),
            kind: "message",
            text: "Kim wrote.",
            message: { ...message, text: "Now.", readAt: at(4) },
          },
        ],
      },
    );
    await open();
    const all = lines();
    expect(all.find((one) => one.includes("Use euros."))).toContain(
      "Not read yet",
    );
    expect(all.find((one) => one.includes("Now."))).toMatch(/Read$/);
  });

  it("shows output as plain text, without colour codes, and copies it", async () => {
    technicalFor("p1");
    const view = await open();
    await userEvent.click(within(log()).getByText("Output"));
    await wait();
    const output = log().querySelector("pre") as HTMLElement;
    expect(output.textContent).toBe("1 failed\n<img src=x onerror=alert(1)>");
    expect(view.container.querySelector("img")).toBeNull();
    const write = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: write },
    });
    await press("Copy");
    expect(write).toHaveBeenCalledWith(
      "1 failed\n<img src=x onerror=alert(1)>",
    );
  });

  it("shortens a long output until all of it is asked for", async () => {
    technicalFor("p1");
    const output = Array.from({ length: 40 }, (_, i) => `row ${i}`).join("\n");
    steps = [step(1, "command", "seq", { output, leftOut: 7 })];
    await open();
    await userEvent.click(within(log()).getByText("Output"));
    await wait();
    const shown = () => log().querySelector("pre")?.textContent ?? "";
    expect(shown()).not.toContain("row 20");
    screen.getByText("7 lines in the middle were not kept.");
    await press("Show all 40 lines");
    expect(shown()).toContain("row 20");
  });

  it("links a changed file to the changes of its ticket", async () => {
    technicalFor("p1");
    await open();
    await press("See the change");
    expect(frame.address).toBe(
      "/tickets/GA-1?tab=changes&file=src%2Frefunds%2Fservice.ts",
    );
  });

  it("leave numbers and terminals out without technical details", async () => {
    const view = await open();
    expect(screen.queryByRole("tab")).toBeNull();
    expect(view.container.textContent).not.toContain("tokens");
  });
});

describe("with every step", () => {
  it("filters by kind and searches, also in outputs", async () => {
    technicalFor("p1");
    await open();
    await userEvent.click(screen.getByRole("radio", { name: "Commands 1" }));
    await wait();
    expect(lines()).toHaveLength(1);
    await userEvent.click(screen.getByRole("radio", { name: "Problems 2" }));
    await wait();
    expect(lines().join("|")).toContain("could not be reached");
    await userEvent.click(screen.getByRole("radio", { name: "All" }));
    const search = screen.getByRole("searchbox", { name: "Search this log" });
    await userEvent.type(search, "onerror");
    await wait();
    expect(lines()).toHaveLength(1);
    expect(log().querySelector("pre")?.textContent).toContain("onerror");
    await userEvent.clear(search);
    await userEvent.type(search, "zebra");
    await wait();
    screen.getByText("Nothing in this log matches “zebra”.");
    // Escape in the field does not leave the page.
    await userEvent.keyboard("{Escape}");
    expect(frame.address).toBe("/running/j1");
  });

  it("stops following when the person scrolls up, and goes on by a button", async () => {
    technicalFor("p1");
    await open();
    const follow = () => screen.getByRole("button", { name: "Follow" });
    expect(follow().getAttribute("aria-pressed")).toBe("true");
    const scroll = (top: number) => {
      const box = log();
      Object.defineProperties(box, {
        scrollHeight: { configurable: true, value: 2000 },
        clientHeight: { configurable: true, value: 400 },
        scrollTop: { configurable: true, writable: true, value: top },
      });
      act(() => {
        box.dispatchEvent(new Event("scroll", { bubbles: true }));
      });
    };
    scroll(1600);
    scroll(600);
    expect(follow().getAttribute("aria-pressed")).toBe("false");
    steps.push(step(6, "text", "One more."), step(7, "text", "And another."));
    await act(() => new Promise((done) => setTimeout(done, 2100)));
    await press("2 new steps");
    expect(follow().getAttribute("aria-pressed")).toBe("true");
    expect(screen.queryByRole("button", { name: /new steps/ })).toBeNull();
  });
});

describe("new steps", () => {
  it("are asked for every 2 seconds, not while hidden or after the end", async () => {
    vi.useFakeTimers();
    const later = async (ms: number) => {
      await act(() => vi.advanceTimersByTimeAsync(ms));
    };
    const node = (
      <SessionContext value={session}>
        <RunLog />
      </SessionContext>
    );
    show(node, lead);
    await later(100);
    expect(asked()).toEqual(["/jobs/j1/steps?after=0"]);
    await later(2000);
    expect(asked().at(-1)).toBe("/jobs/j1/steps?after=5");
    expect(asked()).toHaveLength(2);
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      value: "hidden",
    });
    await later(6000);
    expect(asked()).toHaveLength(2);
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      value: "visible",
    });
    give({ state: "finished" });
    await later(5000);
    const count = asked().length;
    await later(10_000);
    expect(asked()).toHaveLength(count);
  });

  it("come page by page", async () => {
    pageSize = 2;
    technicalFor("p1");
    await open();
    expect(asked().slice(0, 3)).toEqual([
      "/jobs/j1/steps?after=0",
      "/jobs/j1/steps?after=2",
      "/jobs/j1/steps?after=4",
    ]);
    expect(lines().join("|")).toContain("could not be reached");
  });

  it("are loaded after a lost connection, and a line marks the place", async () => {
    await open();
    await connect("offline");
    screen.getByText("You see what was loaded last.");
    steps.push(step(6, "text", "a"), step(7, "text", "b"));
    await connect("online");
    expect(lines().join("|")).toMatch(/Connection lost for 1 seconds?/);
    expect(lines().join("|")).toContain("2 steps loaded when it came back");
  });

  it("show the steps the runner had to drop", async () => {
    steps = [
      step(1, "connection", "3 steps are missing here. Too many waited."),
    ];
    await open();
    expect(lines().join("|")).toContain("3 steps are missing here.");
  });

  it("leave the focus where it is, and are not read out one by one", async () => {
    technicalFor("p1");
    await open();
    await userEvent.click(within(log()).getByText("Output"));
    const summary = within(log()).getByText("Output");
    summary.focus();
    await connect("offline");
    steps.push(step(6, "text", "Later."));
    await connect("online");
    expect(document.activeElement).toBe(summary);
    expect(log().closest("[aria-live]")).toBeNull();
    expect(log().querySelector("[aria-live], [role=status]")).toBeNull();
  });
});

describe("checkpoints and failures", () => {
  it("jump from the list on the left to the place in the log", async () => {
    await open();
    const nav = screen.getByRole("navigation", { name: "Checkpoints" });
    expect(nav.textContent).toContain("1 file changed");
    await userEvent.click(
      within(nav).getByRole("button", { name: /Checkpoint 1/ }),
    );
    await wait();
    expect(document.activeElement?.textContent).toContain("Checkpoint 1");
  });

  it("say why it is stuck and jump to the place", async () => {
    technicalFor("p1");
    give({ state: "stuck", because: "The tests fail.", decisionId: "d1" });
    await open();
    const why = screen.getByRole("region", { name: "Why it is stuck" });
    expect(why.textContent).toContain("The tests fail.");
    await press("Go to the failure");
    expect(document.activeElement?.textContent).toContain("npm test");
    await press("Answer it");
    expect(frame.address).toBe(`/inbox?item=${row.itemId}`);
  });

  it("say why it failed", async () => {
    give({ state: "stopped", because: "It broke off too often." });
    await open();
    screen.getByRole("region", { name: "Why it failed" });
    screen.getByRole("button", { name: "Go to the failure" });
  });

  it("have nothing on top when a person stopped it", async () => {
    give({ state: "stopped", because: "It was stopped." });
    await open();
    expect(screen.queryByRole("region", { name: /^Why/ })).toBeNull();
    expect(screen.queryByText("Working on the next step")).toBeNull();
  });
});

describe("earlier runs", () => {
  it("can be opened", async () => {
    give({}, { earlier: ["j0"] });
    world.answers["/runs/j0"] = {
      ...detail,
      run: { ...row, jobId: "j0", state: "finished" },
      moments: [{ at: at(0), kind: "ended", text: "It handed in its result." }],
    };
    await open();
    await press("Run 2 of 2");
    await press("Run 1");
    expect(frame.address).toBe("/running/j1?run=j0");
    await wait();
    screen.getByRole("button", { name: "Run 1 of 2" });
    expect(lines().join("|")).toContain("It handed in its result.");
  });
});

describe("terminals", () => {
  it("show the running command and the last output, to read only", async () => {
    technicalFor("p1");
    await open();
    await userEvent.click(screen.getByRole("tab", { name: "Terminals" }));
    await wait();
    screen.getByText("Read only. To type, take the run over.");
    const running = screen.getByRole("region", { name: "Running now" });
    expect(running.textContent).toContain("npm run lint");
    const last = screen.getByRole("region", { name: "Last command" });
    expect(last.textContent).toContain("1 failed");
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("say when there is none", async () => {
    technicalFor("p1");
    steps = [];
    give({ doing: undefined });
    await open();
    await userEvent.click(screen.getByRole("tab", { name: "Terminals" }));
    await wait();
    screen.getByText("No terminals open");
  });
});

describe("the states of the page", () => {
  it("has just started", async () => {
    steps = [];
    await open();
    screen.getByText("It has just started. Steps show up here as it works.");
    screen.getByText("Working on the next step");
  });

  it("has no log for an older run", async () => {
    steps = [];
    give({ state: "finished" });
    await open();
    screen.getByText("No step-by-step log was kept for this run.");
  });

  it("says when the log was deleted", async () => {
    steps = [];
    logDeleted = true;
    give({ state: "finished" });
    await open();
    screen.getByText("This log was deleted", { exact: false });
    expect(lines().join("|")).toContain("It started.");
  });

  it("is loading", async () => {
    session.api.request = () => new Promise(() => {});
    await open();
    screen.getByText("Loading…");
  });

  it("cannot be shown to somebody without access", async () => {
    session.api.request = async () => {
      throw new ApiError("not_allowed", "You may not see this run.");
    };
    await open();
    screen.getByText("This log cannot be shown");
    screen.getByText("You may not see this run.");
    screen.getByRole("button", { name: "Back to Running" });
  });

  it("can be tried again when the steps did not load", async () => {
    away = new ApiError("internal", "The server does not answer.");
    await open();
    screen.getByText("The steps did not load");
    away = undefined;
    await press("Try again");
    expect(screen.queryByText("The steps did not load")).toBeNull();
  });

  it("is view only for who may not steer", async () => {
    give({ maySteer: false, personId: "p2" });
    await open(developer);
    screen.getByText("You can see this run, not steer it.");
    expect(screen.queryByRole("button", { name: "Pause" })).toBeNull();
  });

  it("has the buttons of the run", async () => {
    await open();
    screen.getByRole("button", { name: "Pause" });
    screen.getByRole("button", { name: "Stop" });
    screen.getByText("$0.92 so far");
  });

  it("hides whose computer it is when working alone", async () => {
    await open(person(["owner"], { alone: true }));
    expect(screen.queryByText("This computer")).toBeNull();
  });

  it("goes back to the panel with Escape", async () => {
    await open();
    await userEvent.keyboard("{Escape}");
    await wait();
    expect(frame.address).toBe("/running?run=j1");
  });
});

describe("a long log", () => {
  it("is open within 2 seconds, and stays quick to search and filter", async () => {
    technicalFor("p1");
    steps = Array.from({ length: 20_000 }, (_, i) =>
      step(i + 1, i % 2 ? "command" : "text", `step ${i + 1}`, {
        at: at(10),
        ...(i % 2 ? { output: "ok\n".repeat(20) } : {}),
      }),
    );
    let from = performance.now();
    await open();
    expect(performance.now() - from).toBeLessThan(2000);
    expect(asked()).toHaveLength(20);
    expect(lines().length).toBeLessThan(60);
    from = performance.now();
    await userEvent.click(
      screen.getByRole("radio", { name: "Commands 10000" }),
    );
    await userEvent.type(
      screen.getByRole("searchbox", { name: "Search this log" }),
      "19998",
    );
    await wait();
    expect(lines()).toHaveLength(1);
    expect(performance.now() - from).toBeLessThan(2000);
  });
});
