// @vitest-environment jsdom
import type { Agreement, Briefing } from "@asmodeus/contracts";
import { screen, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import { ApiError } from "../../../../app/api.ts";
import { person, start } from "../../../../app/testserver.ts";
import { SessionContext } from "../../../../lib/session.ts";
import { frame, show, wait } from "../../../../parts/harness.tsx";
import { ticket } from "../../testing.ts";
import { TicketPage } from "../TicketPage.tsx";
import { at, decision, world as made, run, task } from "../testing.ts";

const lead = person(["lead"], { id: "p5" });
const tester = person(["qa"], { id: "p6" });

let world = made();

beforeEach(() => {
  localStorage.clear();
  world = made();
  const { server } = world;
  server.tasks = [
    task(1, { title: "Ledger", state: "done", files: ["a.ts"] }),
    task(2, { title: "Refunds", state: "working", files: ["b.ts"] }),
    task(3, {
      title: "Endpoint",
      files: ["b.ts", "c.ts"],
      dependsOnIds: ["k1", "k2"],
    }),
  ];
  server.runs = [run("j2", { taskId: "k2", taskNumber: "GA-1-BE.T2" })];
  server.briefings = [
    {
      jobId: "j2",
      delivery: 1,
      time: at,
      entries: [
        {
          key: "goal",
          title: "Your task",
          source: "Task",
          text: "Write the **refunds**.",
          tokens: 9,
          shortened: false,
        },
      ],
    },
  ] as Briefing[];
  server.agreements = [
    {
      id: "g1",
      revision: 1,
      createdAt: at,
      updatedAt: at,
      fromRepositoryId: "repo1",
      toRepositoryId: "gone",
      kind: "openapi",
      file: "api.yaml",
      names: ["orchard-api"],
      version: 2,
      tests: [],
    },
  ] as Agreement[];
});

async function open(who = person(["owner"]), query = "") {
  start(`/tickets/GA-1?tab=graph${query}`);
  show(
    <SessionContext value={world.session}>
      <TicketPage />
    </SessionContext>,
    who,
  );
  await wait();
  await wait();
}

const press = async (name: RegExp | string) => {
  await userEvent.click(screen.getByRole("button", { name }));
  await wait();
};
const beside = (name = "Task") =>
  within(screen.getByRole("complementary", { name }));

describe("the graph", () => {
  it("shows the parts, then the tasks of one, with why each waits", async () => {
    await open();
    screen.getByText("1 part, built to 1 fixed agreement");
    await press(/^Backend 2 of 6 tasks · working/);
    screen.getByRole("heading", { name: "Backend graph" });
    screen.getByText("1 of 3 tasks done · in orchard");
    screen.getByRole("button", { name: "Ledger Done" });
    screen.getByRole("button", {
      name: "Endpoint Waits for Refunds, because both change the same file",
    });
    expect(
      screen
        .getAllByRole("heading", { name: /^Step/ })
        .map((h) => h.textContent),
    ).toEqual(["Step 1", "Step 2"]);
    await press("Back to all parts");
    screen.getByRole("region", { name: "Parts of the ticket" });
  });

  it("tells what was agreed", async () => {
    await open();
    await press(/^Agreements/);
    const panel = beside("Agreements");
    panel.getByText("orchard-api");
    panel.getByText(/orchard and another repository/);
    await userEvent.keyboard("{Escape}");
    screen.getByRole("complementary", { name: "About this ticket" });
  });

  it("asks to redo or keep what is out of date", async () => {
    world.server.cards = [decision("c1")];
    world.server.tasks = [
      task(1, {
        title: "Ledger",
        state: "done",
        flags: [
          {
            kind: "out_of_date",
            reason: "The requirements changed",
            clearedBy: { decisionId: "c1" },
          },
        ],
      }),
    ];
    await open(undefined, "&part=BE");
    screen.getByRole("button", { name: "Ledger Done, out of date" });
    screen.getByText(/1 task is out of date/);
    await press("Redo or keep them");
    expect(location.search).toBe("");
  });

  it.each([
    [{ state: "ready_for_plan" as const }, "No plan yet"],
    [
      { state: "waiting_for_screens" as const },
      "This ticket waits for its screens",
    ],
    [{ state: "cancelled" as const }, "This ticket was cancelled"],
    [
      { flags: [{ kind: "paused" as const, reason: "", clearedBy: {} }] },
      "This ticket is paused",
    ],
  ])("says why there is no plan: %o", async (part, words) => {
    world.server.tasks = [];
    world.server.runs = [];
    world.server.tickets = [ticket(1, part)];
    await open();
    screen.getByText(words);
  });

  it("says that the plan is being made", async () => {
    world.server.tasks = [];
    world.server.runs = [run("j0", { stage: "plan" })];
    await open();
    screen.getByText("The plan is being made");
  });
});

describe("a task", () => {
  it("shows its agent, what that was told, its runs and its files", async () => {
    await open(undefined, "&task=GA-1-BE.T2");
    const panel = beside();
    panel.getByText("Refunds");
    panel.getByText("Builder");
    panel.getByText("1 file");
    expect(world.server.asked).toContain("/jobs/j2/briefings");
    await press("Your task");
    expect(panel.getByText("refunds").tagName).toBe("STRONG");
    await press("Open the log");
    expect(frame.address).toBe("/running/j2");
  });

  it("starts a question about it, and keeps what was written before", async () => {
    const who = person(["owner"]);
    await open(who, "&task=GA-1-BE.T2");
    localStorage.setItem(
      `asmodeus.draft.${who.person.id}.ticket/t1`,
      '"Is it safe?"',
    );
    await press("Ask about it");
    expect(
      screen.getByRole<HTMLTextAreaElement>("textbox", { name: /^Ask about/ })
        .value,
    ).toBe("Is it safe?\n\nAbout Refunds: ");
  });

  it("gives the focus back to its box", async () => {
    await open(undefined, "&part=BE");
    const box = screen.getByRole("button", { name: /^Refunds/ });
    box.focus();
    await userEvent.keyboard("{Enter}");
    await wait();
    beside();
    expect(document.activeElement).not.toBe(box);
    await userEvent.keyboard("{Escape}");
    await wait();
    expect(screen.queryByRole("complementary", { name: "Task" })).toBeNull();
    expect(document.activeElement).toBe(box);
  });
});

describe("a change of the plan", () => {
  it("saves files and order, and says why it is refused", async () => {
    await open(lead, "&task=GA-1-BE.T3");
    await press("Change the plan");
    const files = screen.getByRole("textbox", { name: "Files it may change" });
    await userEvent.clear(files);
    await userEvent.type(files, "c.ts{Enter} {Enter}d.ts");
    await userEvent.click(screen.getByRole("checkbox", { name: "Refunds" }));
    world.server.no = new ApiError("invalid", "Let one wait for the other.");
    await press("Save");
    expect(screen.getByRole("alert").textContent).toContain("Let one wait");
    await press("Save");
    expect(world.server.sent.at(-1)).toMatchObject({
      method: "PATCH",
      path: "/tasks/k3",
      body: { revision: 1, files: ["c.ts", "d.ts"], dependsOnIds: ["k1"] },
    });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("is only there for who may, and before the work begins", async () => {
    await open(tester, "&task=GA-1-BE.T3");
    beside();
    expect(
      screen.queryByRole("button", { name: "Change the plan" }),
    ).toBeNull();
  });

  it("is not there for a task that has begun", async () => {
    await open(lead, "&task=GA-1-BE.T2");
    beside();
    expect(
      screen.queryByRole("button", { name: "Change the plan" }),
    ).toBeNull();
  });
});
