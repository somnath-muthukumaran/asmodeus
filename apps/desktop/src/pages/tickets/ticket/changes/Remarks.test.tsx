// @vitest-environment jsdom
import type { Remark } from "@asmodeus/contracts";
import { screen, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import { person, start } from "../../../../app/testserver.ts";
import { SessionContext } from "../../../../lib/session.ts";
import { show, wait } from "../../../../parts/harness.tsx";
import { TicketPage } from "../TicketPage.tsx";
import { decision, world as made } from "../testing.ts";
import { changed, example, patch } from "./example.ts";

const me = person(["owner"]);
let world = made();

beforeEach(() => {
  localStorage.clear();
  world = made();
  world.server.changes = { ...example(), mayRemark: true };
  world.server.file = (query) => ({
    file: changed(query.get("path") ?? ""),
    patch,
  });
});

async function open() {
  start("/tickets/GA-1?tab=changes");
  show(
    <SessionContext value={world.session}>
      <TicketPage />
    </SessionContext>,
    me,
  );
  await wait();
  await wait();
}

const press = async (name: RegExp | string) => {
  await userEvent.click(screen.getAllByRole("button", { name })[0] as Element);
  await wait();
};
const file = async () => {
  await press("Show the code");
  await userEvent.click(
    within(screen.getByRole("navigation", { name: "Changed files" })).getByRole(
      "button",
      { name: /service/ },
    ),
  );
  await wait();
};
const sent = () => world.server.sent.map((one) => [one.path, one.body]);

const remark = (part: Partial<Remark>): Remark => ({
  id: "t1.r",
  kind: "comment",
  personId: "p1",
  at: "2026-03-09T10:00:00Z",
  text: "<b>Why?</b>",
  repositoryId: "repo1",
  path: "src/refunds/service.ts",
  line: 2,
  commit: "0f9a1b2c3d",
  ...part,
});

describe("a finding", () => {
  it("is given to the agent or dismissed", async () => {
    await open();
    await press("Ask the agent to fix it");
    await press("Dismiss");
    // It asks why first.
    await press("Dismiss");
    screen.getByText("Write something first.");
    expect(sent()).toHaveLength(1);
    await userEvent.type(
      screen.getByRole("textbox", { name: "Why it is fine as it is" }),
      "A word of ours",
    );
    await press("Dismiss");
    expect(sent()).toMatchObject([
      [
        "/commands/settle-finding",
        { ticketId: "t1", findingId: "f1", how: "give" },
      ],
      [
        "/commands/settle-finding",
        { findingId: "f1", how: "dismiss", note: "A word of ours" },
      ],
    ]);
  });

  it("shows its answer, with Undo until the agent has it", async () => {
    const [first, second] = world.server.changes.findings;
    Object.assign(first as object, {
      remark: remark({ kind: "given", id: "t1.g" }),
    });
    Object.assign(second as object, {
      remark: remark({ kind: "given", sentAt: "2026-03-09T11:00:00Z" }),
    });
    await open();
    screen.getByText("Waits until the ticket is sent back");
    screen.getByText("The agent has it.");
    expect(screen.getAllByRole("button", { name: "Undo" })).toHaveLength(1);
    await press("Undo");
    expect(sent()).toMatchObject([
      ["/commands/take-back", { remarkId: "t1.g" }],
    ]);
  });

  it("has no Undo for what somebody else said", async () => {
    Object.assign(world.server.changes.findings[0] as object, {
      remark: remark({
        kind: "dismissed",
        personId: "p2",
        note: "<b>Fine</b>",
      }),
    });
    await open();
    screen.getByText(/^Dismissed by .*: <b>Fine<\/b>$/);
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
  });

  it("has no buttons for who may not remark", async () => {
    world.server.changes.mayRemark = false;
    await open();
    expect(
      screen.queryByRole("button", { name: /Ask the agent|Dismiss/ }),
    ).toBeNull();
  });
});

describe("a comment on a line", () => {
  it("is written with the keyboard, and the focus goes back", async () => {
    await open();
    await file();
    const line = screen.getByRole("button", { name: "Comment on line 2" });
    expect(
      screen.queryByRole("button", { name: "Comment on removed line 2" }),
    ).toBeNull();
    line.focus();
    await userEvent.keyboard("{Enter}");
    await wait();
    expect(document.activeElement).toBe(
      screen.getByRole("textbox", { name: "Comment" }),
    );
    await userEvent.keyboard("Round it{Meta>}{Enter}{/Meta}");
    await wait();
    expect(sent()).toMatchObject([
      [
        "/commands/comment",
        {
          ticketId: "t1",
          repositoryId: "repo1",
          path: "src/refunds/service.ts",
          line: 2,
          commit: "0f9a1b2c3d",
          text: "Round it",
        },
      ],
    ]);
    expect(screen.queryByRole("textbox", { name: "Comment" })).toBeNull();
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Comment on line 2" }),
    );
  });

  it("stands under its line, and at the file when the line is not shown", async () => {
    world.server.changes.comments = [
      remark({}),
      remark({ id: "t1.old", commit: "older", text: "Old one" }),
    ];
    await open();
    await file();
    const lines = screen.getByRole("region", {
      name: "Lines of src/refunds/service.ts",
    });
    within(lines).getByText("<b>Why?</b>");
    expect(within(lines).queryByText("Old one")).toBeNull();
    screen.getByText("Old one");
    expect(document.body.textContent).toContain("Line 2 of an earlier version");
    expect(document.querySelector("b")).toBeNull();
    await press("Undo");
    expect(sent()[0]?.[0]).toBe("/commands/take-back");
  });
});

describe("the card on the tab", () => {
  it("is the same decision as in the Inbox", async () => {
    const card = decision("c1");
    card.decision.kind = "accept";
    world.server.cards = [card];
    world.server.changes.state = "ready";
    world.server.changes.decisionId = "c1";
    await open();
    await wait();
    screen.getByRole("heading", { name: "Question c1?" });
    screen.getByRole("button", { name: "Ask for changes" });
  });
});

describe("the running result on the ticket page", () => {
  it("is offered once it is in main", async () => {
    Object.assign(world.server.tickets[0] as object, {
      state: "ready_to_release",
    });
    await open();
    screen.getByRole("button", { name: "Open your app" });
    expect(world.server.asked.join()).not.toContain("/open");
  });

  // While it waits for a yes, the card has the button, beside the answers.
  it.each(["in_dev", "in_test"])("is not offered when %s", async (state) => {
    Object.assign(world.server.tickets[0] as object, { state });
    await open();
    expect(
      screen.queryByRole("button", { name: /^Open (it|your)/ }),
    ).toBeNull();
  });
});
