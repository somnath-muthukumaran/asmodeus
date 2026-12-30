// @vitest-environment jsdom
import type {
  InboxCard,
  Me,
  TicketChanges,
  TicketChecks,
} from "@asmodeus/contracts";
import { fireEvent, screen, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../../app/api.ts";
import { person, start, table } from "../../app/testserver.ts";
import { SessionContext } from "../../lib/session.ts";
import { card, now, thing } from "../../pages/inbox/testing.ts";
import { show, wait } from "../harness.tsx";
import { Decision } from "./Decision.tsx";
import { noChanges, noChecks, server } from "./testing.ts";

const costs = (level: "view" | "off") => {
  const access = table();
  access.costs = { ...access.costs, developer: level };
  return person(["developer"], { access });
};
const me = costs("view");
const commits = [{ repositoryId: "r1", commit: "abcdef0123456" }];
const ticket = thing("1", "Refunds");

const accept = (part = {}) =>
  card("c1", "accept", ticket, {
    commits,
    question: "Does it do what you wanted?",
    reason: "Open it and try it.",
    backTo: ["plan", "build"],
    facts: ["All tests passed on this code."],
    ...part,
  });

const check = (id: string, text: string, proven = true) => ({
  check: {
    id,
    revision: 1,
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
    number: id,
    ticketId: ticket.id,
    text,
    state: proven ? ("passed" as const) : ("written" as const),
  },
  tests: [],
  proof: proven
    ? [
        {
          from: "tests" as const,
          outcome: "passed" as const,
          at: now.toISOString(),
          pictures: [],
        },
      ]
    : [],
});

const changes = (): TicketChanges => ({
  ...noChanges(),
  summary: {
    lines: ["Refunds work."],
    at: now.toISOString(),
    outOfDate: false,
  },
  findings: [
    { id: "f1", finding: { text: "One", blocks: false } },
    {
      id: "f2",
      finding: { text: "Two", blocks: false },
      remark: {
        id: "t1.a",
        kind: "given",
        personId: "p1",
        at: now.toISOString(),
        text: "Two",
      },
    },
  ],
  comments: [1, 2].map((n) => ({
    id: `t1.c${n}`,
    kind: "comment" as const,
    personId: "p1",
    at: now.toISOString(),
    text: "Why?",
  })),
  protected: [
    { repositoryId: "r1", path: "db/1.sql", mayApprove: ["lead"] },
    { repositoryId: "r1", path: "AGENTS.md", mayApprove: ["lead"] },
  ],
  ruleChanges: [
    {
      id: "rule1",
      repositoryId: "r1",
      change: {
        path: "AGENTS.md",
        before: "Be kind.\n",
        text: "Be kind.\n<script>alert(1)</script>\n",
        why: "Tests need it.",
      },
      state: "proposed",
      mayApprove: ["lead"],
    },
  ],
  newPackages: [{ repositoryId: "r1", path: "package.json", name: "dayjs" }],
  notChecked: ["Nobody reviewed the code."],
  mayChangeRules: true,
});

let made = server();
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(now);
  localStorage.clear();
  start("/inbox");
  made = server();
  made.world.answers[`/tickets/${ticket.id}/checks`] = {
    ...noChecks(),
    checks: [check("A1", "Refunds work"), check("A2", "Old ones stay", false)],
  } satisfies TicketChecks;
  made.world.answers[`/tickets/${ticket.id}/changes`] = changes();
});
afterEach(() => {
  vi.useRealTimers();
});

async function open(one: InboxCard = accept(), who: Me = me) {
  show(
    <SessionContext value={made.session}>
      <Decision card={one} now={now.getTime()} />
    </SessionContext>,
    who,
  );
  await wait();
  await wait();
}

const text = () => document.body.textContent ?? "";
const press = async (name: string | RegExp) => {
  await userEvent.click(screen.getByRole("button", { name }));
  await wait();
};
const sent = () => made.world.sent;
const type = (label: string, value: string) =>
  userEvent.type(screen.getByRole("textbox", { name: label }), value);

describe("the card to accept a ticket", () => {
  it("has what was wanted first, then proof, review, code and what stands apart", async () => {
    await open();
    const order = [
      "You wanted: Refunds work · Old ones stay",
      "1 of 2 checks has proof",
      "The Reviewer · 1 finding has no answer",
      "0 files, +0 −0",
      "Files with rules",
      "Protected files",
      "New packages",
      "What nobody checked",
      "1 of 2 checks passed · 1 finding has no answer",
      "Review and accept",
    ];
    const places = order.map((part) => text().indexOf(part));
    expect(places).not.toContain(-1);
    expect(places).toEqual([...places].sort((a, b) => a - b));
    // The details are folded.
    expect(screen.queryByText("Refunds work.")).toBeNull();
    await press("Review");
    screen.getByText("Refunds work.");
    await press("Proof");
    screen.getByRole("button", { name: "Open the proof" });
    // A file with rules is not listed a second time.
    expect(text().split("db/1.sql")).toHaveLength(2);
  });

  it("keeps what is known today out of a card that was sent back", async () => {
    await open(accept({ state: "sent_back", answer: "build" }));
    screen.getByText("All tests passed on this code.");
    expect(screen.queryByText(/checks? passed/)).toBeNull();
    expect(screen.queryByText("Proof")).toBeNull();
    expect(screen.queryByText("dayjs")).toBeNull();
  });

  it("shows the facts and no prompt where there is nothing to see", async () => {
    await open(
      accept({
        reason: "Everything should look the same as before.",
        facts: ["The list opens in 80 ms. Before it took 900 ms."],
      }),
    );
    screen.getByText("Nothing to look at");
    screen.getByText("The list opens in 80 ms. Before it took 900 ms.");
    expect(screen.queryByRole("button", { name: "Open it" })).toBeNull();
  });

  it("offers no yes to somebody who may not decide", async () => {
    await open({ ...accept({ mayDecide: ["qa"] }), waitsForIds: [] });
    expect(screen.queryByRole("button", { name: /^Accept/ })).toBeNull();
    screen.getByRole("button", { name: "Open it" });
  });

  it("asks for a reason when something is missing", async () => {
    await open(accept({ notReadyBecause: "One check has no proof." }));
    expect(text()).toContain("One check has no proof.");
    await press("Accept with a reason");
    await press("Accept anyway");
    await press("Accept with a reason");
    screen.getByText("Write something first.");
    expect(sent()).toEqual([]);
  });

  it("asks once more when nobody opened it, and leads to it", async () => {
    made.world.answers[`/tickets/${ticket.id}/open`] = {
      state: "ran",
      missing: [],
    };
    await open();
    await press("Accept");
    screen.getByText("You have not opened it yet. Accept it anyway?");
    expect(sent()).toEqual([]);
    await press("Review it first");
    screen.getByRole("dialog", { name: "Review it" });
    await press("Not now");
    // Opened, so nothing is asked any more.
    await press("Accept");
    expect(sent()).toMatchObject([
      { path: "/commands/decide", body: { answer: "yes" } },
    ]);
  });

  it("has looking, yes and no side by side, and answers from the dialog", async () => {
    const path = `/tickets/${ticket.id}/open`;
    made.world.answers[path] = { state: "starting", missing: [] };
    await open();
    const row = screen.getByRole("button", { name: "Accept" }).parentElement;
    expect(
      [...(row?.querySelectorAll("button") ?? [])].map((b) => b.textContent),
    ).toEqual(["Review and accept", "Accept", "Ask for changes", "More"]);
    expect(screen.queryByRole("button", { name: /^Open it/ })).toBeNull();
    await press("Review and accept");
    const dialog = () => within(screen.getByRole("dialog"));
    // Nothing to judge while it starts.
    expect(dialog().queryByRole("button", { name: "Accept" })).toBeNull();
    await press("Not now");
    made.world.answers[path] = { state: "ran", missing: [] };
    await press("Review and accept");
    await userEvent.click(
      dialog().getByRole("button", { name: "Ask for changes" }),
    );
    await wait();
    await type("What is wrong?", "It has to be blue");
    await press("Send back");
    expect(sent()[0]?.body).toMatchObject({ note: "It has to be blue" });
  });

  it("begins with what the person had asked for, and what was done", async () => {
    made.world.answers[`/tickets/${ticket.id}/changes`] = {
      ...changes(),
      asked: {
        personId: "p1",
        at: now.toISOString(),
        text: "Make the button blue",
        along: [],
        state: "passed",
        done: ["The button is blue now."],
      },
    } satisfies TicketChanges;
    await open();
    const box = within(
      screen.getByRole("region", { name: "What was asked for" }),
    );
    box.getByText("Make the button blue");
    box.getByText("Done");
    box.getByText("The button is blue now.");
    expect(text()).toMatch(/You asked for: Make/);
    expect(text()).not.toContain("You wanted:");
  });

  it("asks nothing more when there is nothing to see", async () => {
    await open(
      accept({ reason: "Everything should look the same as before." }),
    );
    await press("Accept");
    expect(sent()).toHaveLength(1);
  });

  it("says that something is missing and names what goes along", async () => {
    await open();
    await press("Ask for changes");
    expect(text()).toContain(
      "It goes back to the build, with three new tries.",
    );
    expect(text()).toContain("2 comments and 1 finding go along.");
    expect(text()).not.toContain("Estimate:");
    await press("Send back");
    screen.getByText("Write something first.");
    await type("What is wrong?", "The total is wrong");
    await press("Send back");
    expect(sent()).toEqual([
      {
        path: "/commands/send-back",
        body: {
          decisionId: "c1",
          note: "The total is wrong",
          why: "missed",
          versions: [],
          commits,
        },
      },
    ]);
  });

  it("shows the price of a new wish before it is sent", async () => {
    made.world.answers["/costs/estimate"] = {
      range: { low: 2, high: 5 },
      from: "app",
      spent: 0,
      reserved: 0,
    };
    await open();
    await press("Ask for changes");
    await userEvent.click(
      screen.getByRole("radio", { name: "I want something else as well" }),
    );
    await wait();
    expect(text()).toContain("Estimate: $2 to $5");
    expect(made.world.asked).toContain(
      `/costs/estimate?itemKind=ticket&itemId=${ticket.id}&again=true`,
    );
    await type("What do you want as well?", "An export");
    await press("Send back");
    expect(sent()[0]?.body).toMatchObject({ why: "new_wish" });
  });

  it("says that a price is not known, and hides it without costs", async () => {
    made.world.answers["/costs/estimate"] = {
      range: { low: 0, high: 0 },
      from: "app",
      spent: 0,
      reserved: 0,
    };
    const wish = async () => {
      await press("Ask for changes");
      await userEvent.click(
        screen.getByRole("radio", { name: "I want something else as well" }),
      );
      await wait();
    };
    await open();
    await wish();
    expect(text()).toContain("Estimate: price not known");
    document.body.innerHTML = "";
    made.world.asked.length = 0;
    await open(accept(), costs("off"));
    await wish();
    expect(text()).not.toContain("Estimate:");
    expect(made.world.asked.join()).not.toContain("costs/estimate");
  });

  it("puts in exactly the texts shown, after a warning", async () => {
    await open();
    expect(document.querySelector("script")).toBeNull();
    screen.getByText("<script>alert(1)</script>");
    screen.getByText("Lead may approve it");
    await press("Put this text in");
    const dialog = screen.getByRole("alertdialog");
    expect(dialog.textContent).toContain("sets rules for agents");
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Put this text in" }),
    );
    await wait();
    expect(sent()).toEqual([
      {
        path: "/commands/change-rules",
        body: { ticketId: ticket.id, changeIds: ["rule1"], commits },
      },
    ]);
  });

  it("says that the text changed and does not send it again", async () => {
    made.world.reply = async () => {
      throw new ApiError("out_of_date", "Look again.");
    };
    await open();
    const before = made.world.asked.length;
    await press("Put this text in");
    fireEvent.click(
      within(screen.getByRole("alertdialog")).getByRole("button", {
        name: "Put this text in",
      }),
    );
    await wait();
    await wait();
    screen.getByText(/The text has changed since you looked/);
    expect(sent()).toHaveLength(1);
    expect(made.world.asked.length).toBeGreaterThan(before);
  });

  it("offers no rule without the right to approve", async () => {
    made.world.answers[`/tickets/${ticket.id}/changes`] = {
      ...changes(),
      mayChangeRules: false,
    };
    await open();
    expect(screen.queryByRole("button", { name: /Put this/ })).toBeNull();
  });

  it("names no role to somebody who works alone", async () => {
    await open(accept(), person(["owner"], { alone: true }));
    expect(text()).not.toMatch(/Lead|may approve/);
    expect(text()).toContain("needs your yes");
  });

  it("says when the proof did not come, and offers no yes", async () => {
    made.world.broken.add(`/tickets/${ticket.id}/checks`);
    await open();
    expect(screen.getByRole("alert").textContent).toContain(
      "The proof did not come.",
    );
    expect(
      screen.getByRole<HTMLButtonElement>("button", { name: "Accept" })
        .disabled,
    ).toBe(true);
  });
});
