// @vitest-environment jsdom
import type { ByHand, RunRow } from "@asmodeus/contracts";
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import { ApiError } from "../../app/api.ts";
import { person, start } from "../../app/testserver.ts";
import { SessionContext } from "../../lib/session.ts";
import { WithYou } from "../../pages/home/WithYou.tsx";
import { world as made, run } from "../../pages/tickets/ticket/testing.ts";
import { show, wait } from "../harness.tsx";
import { TakeOver } from "./TakeOver.tsx";
import { failing, noteFrom, since, testLine, warnings } from "./words.ts";

let world = made();
beforeEach(() => {
  start("/");
  world = made();
});

const file = (path: string, part = {}) => ({
  path,
  how: "changed" as const,
  outside: false,
  protected: false,
  ...part,
});
const hand = (part: Partial<ByHand> = {}): ByHand => ({
  personId: "p1",
  since: new Date(Date.now() - 12 * 60_000).toISOString(),
  state: "open",
  where: "editor",
  opens: 1,
  files: [],
  ...part,
});
const mine = (part: Partial<ByHand> = {}) =>
  run("j1", { state: "with_person", mayTakeOver: false, byHand: hand(part) });

const tree = (row: RunRow) => (
  <SessionContext value={world.session}>
    <TakeOver run={row} name="Backend 3" />
  </SessionContext>
);
const open = (row: RunRow) => {
  cleanup();
  return show(tree(row), person(["owner"]));
};
const press = (name: string | RegExp) =>
  userEvent.click(screen.getByRole("button", { name }));
const button = (name: string) =>
  screen.getByRole<HTMLButtonElement>("button", { name });
const posted = () => world.server.sent.map((s) => [s.path, s.body]);

describe("taking over", () => {
  it("is offered only to who may, and only while the run goes on", () => {
    open(run("j1", { mayTakeOver: false }));
    expect(screen.queryByRole("button")).toBeNull();
    open(run("j1", { state: "finished" }));
    expect(screen.queryByRole("button")).toBeNull();
    open(run("j1", { state: "with_person", byHand: hand({ personId: "p2" }) }));
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("asks where to work, and waits for the step", async () => {
    open(run("j1"));
    await press("Take over");
    const box = within(screen.getByRole("dialog"));
    box.getByText(/finishes its current step and saves a checkpoint/);
    await userEvent.click(box.getByRole("radio", { name: /VS Code/ }));
    await userEvent.click(box.getByRole("button", { name: "Take over" }));
    expect(posted()).toEqual([
      [
        "/commands/take-over",
        expect.objectContaining({ jobId: "j1", where: "editor" }),
      ],
    ]);
    expect(world.server.sent[0]?.body).not.toHaveProperty("atOnce");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("can stop the agent at once, when it works", async () => {
    open(run("j1"));
    await press("Take over");
    await userEvent.click(screen.getByRole("checkbox"));
    await userEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "Take over",
      }),
    );
    expect(world.server.sent[0]?.body).toMatchObject({ atOnce: true });
    open(run("j1", { state: "stuck" }));
    await press("Take over");
    expect(screen.queryByRole("checkbox")).toBeNull();
  });

  it("stays open and says why when the server refuses", async () => {
    world.server.no = new ApiError("not_allowed", "Not for you.");
    open(run("j1"));
    await press("Take over");
    await userEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "Take over",
      }),
    );
    expect((await screen.findByRole("alert")).textContent).toContain(
      "Not for you",
    );
  });

  it("shows that the step is being finished, and what went wrong", () => {
    open(mine({ state: "stopping" }));
    button("Finishing its step");
    open(mine({ problem: "VS Code is not there." }));
    screen.getByText("VS Code is not there.");
    open(mine({ state: "waits_for_yes" }));
    screen.getByText(/after a yes to the protected file/);
  });

  it("opens the same place again", async () => {
    open(mine());
    await press("Open again");
    expect(posted()).toEqual([
      [
        "/commands/take-over",
        expect.objectContaining({ jobId: "j1", where: "editor" }),
      ],
    ]);
    await screen.findByText("It opens again in VS Code.");
  });
});

describe("handing back", () => {
  it("shows the files, warns, runs the tests once and drafts a note", async () => {
    const files = [
      file("src/a.ts"),
      file("src/b.ts", { outside: true }),
      file("AGENTS.md", { outside: true, protected: true }),
    ];
    open(mine({ files }));
    await press("Hand back");
    screen.getByText("src/a.ts");
    screen.getByText(/^b\.ts is not part of this task/);
    screen.getByText(/^AGENTS\.md is a protected file/);
    await wait();
    expect(posted()).toEqual([
      ["/commands/test-by-hand", expect.objectContaining({ jobId: "j1" })],
    ]);
    // The answer of the made-up server is not in the list, so it is not asked again.
    await wait();
    expect(world.server.sent).toHaveLength(1);
    const note = screen.getByRole<HTMLTextAreaElement>("textbox", {
      name: /A note for the agent/,
    });
    expect(note.value).toBe("I changed a.ts, b.ts and AGENTS.md. Keep that.");
    await userEvent.clear(note);
    await userEvent.type(note, "Use my lock");
    await userEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "Hand back",
      }),
    );
    expect(world.server.sent).toHaveLength(2);
    expect(world.server.sent[1]).toMatchObject({
      path: "/commands/hand-back",
      body: { next: "go_on", note: "Use my lock" },
    });
  });

  it("goes on from the checkpoint when nothing changed", async () => {
    open(mine());
    await press("Hand back");
    screen.getByText(/goes on from its last checkpoint/);
    await wait();
    expect(world.server.sent).toEqual([]);
    expect(
      screen.getByRole<HTMLTextAreaElement>("textbox", {
        name: /A note for the agent/,
      }).value,
    ).toBe("");
  });

  it("finishes only after the tests, and with a reason when one fails", async () => {
    const files = [file("src/a.ts")];
    open(mine({ files, tests: { outcome: "wanted" } }));
    await press("Hand back");
    await userEvent.click(screen.getByRole("radio", { name: /is finished/ }));
    expect(button("Finish the task").disabled).toBe(true);
    open(mine({ files, tests: { outcome: "failed", failed: ["x"] } }));
    await press("Hand back");
    await userEvent.click(screen.getByRole("radio", { name: /is finished/ }));
    expect(button("Finish the task").disabled).toBe(true);
    await userEvent.type(
      screen.getByRole("textbox", {
        name: "1 test still fails. Why is the task finished?",
      }),
      "It fails on main too",
    );
    await press("Finish the task");
    expect(world.server.sent[0]).toMatchObject({
      path: "/commands/hand-back",
      body: { next: "finished", reason: "It fails on main too" },
    });
  });

  it("keeps what was written when it is closed", async () => {
    open(mine());
    await press("Hand back");
    await userEvent.type(
      screen.getByRole("textbox", { name: /A note for the agent/ }),
      "Half a thought",
    );
    await press("Keep working");
    await press("Hand back");
    screen.getByDisplayValue("Half a thought");
  });
});

describe("the line on Home", () => {
  const home = () =>
    show(
      <SessionContext value={world.session}>
        <WithYou />
      </SessionContext>,
      person(["owner"]),
    );

  it("says nothing when no task is with this person", async () => {
    world.server.runs = [
      run("j1"),
      run("j2", { state: "with_person", byHand: hand({ personId: "p2" }) }),
    ];
    home();
    await wait();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("names the task and for how long, and hands it back", async () => {
    world.server.runs = [mine()];
    home();
    const line = await screen.findByRole("button");
    expect(line.textContent).toMatch(
      /^You have had Backend 3 of Ticket 1 for 12 min, and its agent waits/,
    );
    await userEvent.click(line);
    screen.getByRole("dialog", { name: "Hand back Backend 3 of Ticket 1" });
  });

  it("leads to Running when there are several", async () => {
    world.server.runs = [mine(), { ...mine(), jobId: "j2" }];
    home();
    await screen.findByRole("button");
    await press(/You have 2 tasks, and their agents wait/);
    await waitFor(() => expect(location.pathname).toBe("/running"));
  });
});

describe("words", () => {
  it("counts and lists", () => {
    expect(noteFrom([])).toBe("");
    const many = ["a", "b", "c", "d", "e"].map((n) => file(`x/${n}.ts`));
    expect(noteFrom(many)).toBe(
      "I changed a.ts, b.ts, c.ts and 2 more. Keep that.",
    );
    expect(warnings([file("a.ts")], "someone")).toEqual([]);
    expect(failing({ outcome: "failed" })).toBe("The tests still fail");
    expect(failing({ outcome: "failed", failed: ["a", "b"] })).toBe(
      "2 tests still fail",
    );
    expect(testLine({ outcome: "failed", failed: ["pays twice"] })).toBe(
      "Tests on your changes: 1 failed (pays twice)",
    );
    const now = new Date("2026-03-03T12:00:00Z");
    expect(since("2026-03-03T11:59:40Z", now)).toBe("");
    expect(since("2026-03-03T09:30:00Z", now)).toBe(" for 2 h");
  });
});
