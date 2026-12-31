// @vitest-environment jsdom
import type { CostSum, UsagePanel } from "@asmodeus/contracts";
import { act, render, screen } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Frame } from "./Frame.tsx";
import {
  happened,
  person,
  Socket,
  secret,
  server,
  start,
  table,
} from "./testserver.ts";

vi.mock("../shell/index.ts", () => ({
  inApp: () => false,
  watchLinks: () => () => {},
}));

const sum = (usd: number, more: Partial<CostSum> = {}): CostSum => ({
  usd,
  countsAs: usd,
  lines: 3,
  notKnown: 0,
  coveredByPlan: 0,
  input: 1000,
  cacheWrite: 0,
  cacheRead: 0,
  output: 500,
  ...more,
});
const soon = (minutes: number) =>
  new Date(Date.now() + minutes * 60_000 + 5000).toISOString();

const panel = (): UsagePanel => ({
  warnAt: 0.95,
  tools: [
    {
      provider: "claude",
      ready: true,
      today: sum(12),
      windows: [
        { name: "5 hours", used: 0.42, minutes: 300, resetsAt: soon(130) },
        { name: "Weekly", used: 0.9, minutes: 10080, resetsAt: soon(5040) },
        { name: "Monthly", used: 0.1 },
      ],
    },
    { provider: "codex", ready: true, today: sum(2.2), windows: [] },
    { provider: "opencode", ready: false, today: sum(0), windows: [] },
  ],
  agents: ["discovery", "build", "build"],
  today: sum(14.2),
  month: { sum: sum(84.3), limit: 300, over: false },
});

/** The panel as the server sends it to those who may not see costs. */
function blind(data: UsagePanel): UsagePanel {
  return JSON.parse(
    JSON.stringify(data, (key, value) =>
      ["usd", "countsAs", "coveredByPlan", "limit"].includes(key)
        ? undefined
        : value,
    ),
  );
}

function ready(data: UsagePanel = panel(), me = person(["owner"])) {
  start();
  server.me = me;
  server.answers["/usage"] = data;
}
const open = () =>
  render(<Frame url="http://127.0.0.1:5000" secret={secret} />);
const button = () => screen.findByRole("button", { name: /^Usage/ });
async function show() {
  open();
  await userEvent.click(await button());
  return screen.getByRole("dialog", { name: "Usage" });
}
const region = (name: string) => screen.getByRole("region", { name });

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("usage in the sidebar", () => {
  it("shows today and the two periods that are used most", async () => {
    ready();
    open();
    await screen.findByText("$14.20 today");
    const words = (await button()).textContent;
    expect(words).toContain("Claude Code Weekly");
    expect(words).toContain("Claude Code 5 hours");
    expect(words).not.toContain("Monthly");
  });

  it("says in one line what there is when no tool named a period", async () => {
    const data = panel();
    data.tools = data.tools.slice(1, 2);
    data.today = sum(0, { lines: 0 });
    ready(data);
    open();
    await screen.findByText("Nothing used today");
    screen.getByText("No plan use reported yet");
  });

  it("is hidden while the sidebar is narrow", async () => {
    ready();
    open();
    await button();
    await userEvent.click(
      screen.getByRole("button", { name: "Collapse the sidebar" }),
    );
    expect(screen.queryByRole("button", { name: /^Usage/ })).toBeNull();
  });
});

describe("the usage panel", () => {
  it("shows each period with its pace, and invents none", async () => {
    ready();
    const dialog = await show();
    expect(dialog.textContent).toContain("Updated just now");
    const claude = region("Claude Code").textContent;
    expect(claude).toContain("$12.00 today");
    expect(claude).toContain("resets in 2 h 10 min");
    expect(claude).toContain("42%");
    expect(claude).toContain("Under pace");
    expect(claude).toContain("Ahead of even pace");
    expect(claude).toMatch(/resets (Mon|Tue|Wed|Thu|Fri|Sat|Sun) \d\d:\d\d/);
    expect(screen.getAllByTitle("Even pace for this window").length).toBe(2);
    expect(region("Codex").textContent).toContain(
      "Codex has not said how much of its plan is used.",
    );
    expect(region("Codex").textContent).not.toContain("%");
    expect(region("OpenCode").textContent).toContain(
      "Not signed in on this computer.",
    );
    expect(dialog.textContent).toContain(
      "Working on your computer now: Discovery, Build",
    );
    expect(dialog.textContent).toContain("This month in all apps");
    expect(dialog.textContent).toContain("$84.30 of $300");
    expect(dialog.textContent).toContain("even pace.");
    screen.getByRole("link", { name: "See all costs" });
    screen.getByRole("link", { name: "Your providers" });
  });

  it.each([
    [1, "Used up"],
    [0.97, "Almost out"],
    [0.52, "On pace"],
  ])("puts %s used in words", async (used, words) => {
    const data = panel();
    data.tools = [
      {
        provider: "claude",
        ready: true,
        usedUp: used === 1,
        today: sum(1),
        windows: [{ name: "Day", used, minutes: 100, resetsAt: soon(50) }],
      },
    ];
    ready(data);
    await show();
    expect(region("Claude Code").textContent).toContain(words);
    expect(!!screen.queryByText("The limit is reached.")).toBe(used === 1);
  });

  it("warns at the level of the organisation, and names what goes on", async () => {
    const data = panel();
    data.warnAt = 0.8;
    Object.assign(data.tools[0] as object, { next: "codex" });
    ready(data);
    await show();
    expect((await button()).textContent).toContain(
      "Claude Code runs low, Codex takes over",
    );
    expect(region("Claude Code").textContent).toContain("Runs low");
  });

  it("says where the work goes when a plan is used up", async () => {
    const data = panel();
    Object.assign(data.tools[0] as object, { usedUp: true, next: "codex" });
    ready(data);
    await show();
    expect((await button()).textContent).toContain(
      "Claude Code: the limit is reached, Codex takes over",
    );
    expect(region("Claude Code").textContent).toContain("Work goes to Codex.");
  });

  it("says when a tool was not looked at, and when no agent works", async () => {
    const data = panel();
    data.tools = [{ provider: "claude", today: sum(0), windows: [] }];
    data.agents = [];
    ready(data);
    const dialog = await show();
    expect(dialog.textContent).toContain("Not looked at yet.");
    expect(dialog.textContent).toContain(
      "No agent works on your computer now.",
    );
  });

  it("shows no amount to those who may not see costs", async () => {
    const access = table();
    access.costs = {};
    ready(blind(panel()), person(["developer"], { access }));
    const dialog = await show();
    expect(dialog.textContent).not.toContain("$");
    expect((await button()).textContent).not.toContain("$");
    expect(dialog.textContent).toContain("Within the limit");
    expect(screen.queryByRole("link", { name: "See all costs" })).toBeNull();
  });

  it("says to them when the limit is reached", async () => {
    const data = panel();
    data.month.over = true;
    ready(blind(data));
    const dialog = await show();
    expect(dialog.textContent).toContain("The limit is reached");
    expect(dialog.textContent).not.toContain("$");
  });

  it("never shows nothing for a price that is not known", async () => {
    const data = panel();
    data.today = sum(0, { notKnown: 3 });
    data.tools = [{ ...data.tools[1], today: data.today } as never];
    data.month = { sum: sum(5, { notKnown: 1 }), over: false };
    ready(data);
    const dialog = await show();
    expect((await button()).textContent).toContain("Price not known today");
    expect(region("Codex").textContent).toContain(
      "Price not known today · 1,500 tokens",
    );
    expect(dialog.textContent).toContain(
      "$5.00, price not known for part · 1,500 tokens",
    );
    expect(dialog.textContent).not.toContain("$0");
  });

  it("asks for the month of the chosen app", async () => {
    ready();
    server.me = {
      ...server.me,
      organisation: { id: "o1", name: "Acme Works", shortName: "Acme" },
    };
    server.answers["/apps"] = [
      { id: "a1", name: "Shop", key: "SHP", strategy: "mvp", archived: false },
    ];
    server.answers["/usage?appId=a1"] = {
      ...panel(),
      month: { sum: sum(7), over: false },
    };
    localStorage.setItem("asmodeus.prefs.p1", JSON.stringify({ app: "a1" }));
    const dialog = await show();
    await screen.findByText("This month in Shop");
    expect(dialog.textContent).toContain("$7.00");
  });

  it("reads again after a change and on refresh", async () => {
    ready();
    await show();
    for (const object of ["job", "stage_run", "app", "person", "cost_line"]) {
      server.asked = [];
      await happened(object);
      expect(server.asked).toContain("/usage");
    }
    server.asked = [];
    server.answers["/usage"] = { ...panel(), today: sum(20) };
    await userEvent.click(
      screen.getByRole("button", { name: "Refresh usage" }),
    );
    await screen.findByText("$20.00 today");
    expect(server.asked).toEqual(["/usage"]);
  });

  it("keeps what was loaded last while offline, and says so", async () => {
    ready();
    const dialog = await show();
    server.down = true;
    act(() => Socket.all.at(-1)?.close());
    await screen.findByText(/this is what was loaded last/);
    expect(dialog.textContent).toContain("$84.30 of $300");
  });

  it("opens and closes with the keyboard", async () => {
    ready();
    open();
    (await button()).focus();
    await userEvent.keyboard("{Enter}");
    screen.getByRole("dialog", { name: "Usage" });
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(await button());
  });
});

describe("agents at the bottom", () => {
  it("counts them and leads to Running", async () => {
    for (const [agents, words] of [
      [1, "1 agent"],
      [3, "3 agents"],
    ] as const) {
      ready();
      server.counts = { decisions: 0, agents, decisionsByApp: {} };
      open();
      await userEvent.click(await screen.findByRole("button", { name: words }));
      expect(location.pathname).toBe("/running");
    }
  });

  it("is left out with none, when narrow, and without Running", async () => {
    const none = () => screen.queryByRole("button", { name: /agents?$/ });
    ready();
    open();
    await button();
    expect(none()).toBeNull();

    ready();
    server.counts = { decisions: 0, agents: 2, decisionsByApp: {} };
    open();
    await screen.findByRole("button", { name: "2 agents" });
    await userEvent.click(
      screen.getByRole("button", { name: "Collapse the sidebar" }),
    );
    expect(none()).toBeNull();

    const access = table();
    access.running = {};
    ready(panel(), person(["developer"], { access }));
    server.counts = { decisions: 0, agents: 2, decisionsByApp: {} };
    open();
    await button();
    expect(none()).toBeNull();
  });
});
