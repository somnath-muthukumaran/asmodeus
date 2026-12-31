// @vitest-environment jsdom
import {
  accessDefaults,
  type DecisionKind,
  decisionDefaults,
  type InboxCard,
  type Me,
} from "@asmodeus/contracts";
import { act, fireEvent, screen, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../../app/api.ts";
import { person, start, table } from "../../app/testserver.ts";
import { SessionContext } from "../../lib/session.ts";
import { card, now, signed, thing } from "../../pages/inbox/testing.ts";
import { ticket as aTicket } from "../../pages/tickets/testing.ts";
import { show, wait } from "../harness.tsx";
import { Decision, type DecisionProps } from "./Decision.tsx";
import { server } from "./testing.ts";

const me = person(["developer"]);
const lead = person(["lead"]);
const alone = person(["owner"], { alone: true });
const ticket = thing("1", "Refunds");
const idea = thing("3", "Exports", { kind: "idea", state: "split" });

let made = server();

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(now);
  start("/inbox");
  made = server();
});
afterEach(() => {
  vi.useRealTimers();
});

async function open(
  one: InboxCard,
  who: Me = me,
  more: Partial<DecisionProps> = {},
) {
  const view = show(
    <SessionContext value={made.session}>
      <Decision card={one} now={now.getTime()} {...more} />
    </SessionContext>,
    who,
  );
  await wait();
  return view;
}

const button = (name: string | RegExp) => screen.getByRole("button", { name });
const no = (name: string | RegExp) =>
  expect(screen.queryByRole("button", { name })).toBeNull();
const press = async (name: string | RegExp) => {
  await userEvent.click(button(name));
  await wait();
};
const type = (label: string | RegExp, text: string) =>
  userEvent.type(screen.getByRole("textbox", { name: label }), text);
const sent = () => made.world.sent;
const more = async (item?: string) => {
  await userEvent.click(button("More"));
  if (item) await userEvent.click(screen.getByRole("menuitem", { name: item }));
  await wait();
};

const versions = [{ documentId: "d1", version: 2, fingerprint: "f1" }];
const commits = [{ repositoryId: "r1", commit: "abcdef0123456" }];
const requirements = {
  id: "d1",
  type: "requirements",
  version: 2,
  facts: [
    { text: "Tax is rounded per item", trust: "assumed" },
    { text: "Refunds exist", trust: "confirmed" },
  ],
};

const accept = (part = {}) =>
  card("c1", "accept", ticket, {
    commits,
    versions,
    afterYes: "The ticket goes to merge.",
    afterNo: "It goes back.",
    backTo: ["plan", "build"],
    ...part,
  });

describe("the card", () => {
  it("shows what is asked, by whom and what happens", async () => {
    made.world.answers["/documents"] = [requirements];
    await open(
      card("c1", "what", idea, {
        versions,
        mayDecide: ["developer"],
        afterYes: "The work goes on.",
        afterNo: "Written again.",
        facts: ["Two sections changed"],
      }),
    );
    screen.getByRole("heading", { name: "Question c1?" });
    screen.getByText("Reason c1.");
    screen.getByText("v2");
    screen.getByText("waiting 10 min");
    screen.getByText("The work goes on.");
    screen.getByText("Written again.");
    screen.getByText("Two sections changed");
    const steps = screen.getByRole("list", { name: "Steps" });
    expect(steps.textContent).toContain("What, now");
    expect(steps.textContent).toContain("Try and accept, to come");
    screen.getByText("You decide");
  });

  it("asks who changes a file, and whether a change of it may go in", async () => {
    const view = await open(
      card("c1", "file", ticket, { mayDecide: ["developer"] }),
    );
    button("I change it myself");
    button("Leave it");
    view.unmount();
    await open(
      card("c2", "file", ticket, {
        mayDecide: ["developer"],
        facts: ["AGENTS.md"],
      }),
    );
    button("Approve the change");
    button("Ask for changes");
    no("I change it myself");
  });

  it("marks done and left out gates", async () => {
    made.world.answers["/decisions"] = [
      card("c0", "what", idea, { state: "done" }).decision,
    ];
    await open(card("c1", "plan_price", idea));
    const steps = screen.getByRole("list", { name: "Steps" }).textContent;
    expect(steps).toContain("What, done");
    expect(steps).toContain("Look, left out");
  });

  it("says what happens to each part of a prototype", async () => {
    made.world.answers["/tickets"] = [
      aTicket(1, {
        ideaId: idea.id,
        title: "Sign in",
        fromPrototype: "again",
        range: { low: 1, high: 3 },
      }),
    ];
    await open(card("c1", "plan_price", idea));
    screen.getByText("Build again · $1 to $3");
  });

  it("has a preview and answers for every kind", async () => {
    for (const { key } of decisionDefaults.decisions) {
      made = server();
      const view = await open(
        card(key, key, idea, {
          facts: [`About ${key}`],
          ...(key === "stuck" && {
            options: [{ key: "skip", text: "Skip it" }],
          }),
        }),
      );
      if (key === "questions") {
        screen.getByRole("textbox", { name: `Question ${key}?` });
      } else if (key === "conflict") {
        // Its facts are names of files, which only stand there when asked for.
        no(`About ${key}`);
        button("See the conflict");
      } else {
        screen.getByText(`About ${key}`);
      }
      button("Who decides what");
      expect(screen.getAllByRole("button").length).toBeGreaterThan(1);
      view.unmount();
    }
  });
});

describe("who may decide", () => {
  const theirs = () => accept({ mayDecide: ["qa"] });

  it("sees who can, and has no answer", async () => {
    await open({ ...theirs(), waitsForIds: ["p2"] });
    screen.getByText("View only");
    screen.getAllByText("Waiting for Kim");
    no("Accept");
    no("Ask for changes");
    no("More");
    no(/Decide as/);
  });

  it("lets an Owner stand in", async () => {
    await open({ ...theirs(), waitsForIds: ["p2"] }, person(["owner"]));
    no("Accept");
    await press("Decide as QA");
    screen.getByText("You decide in place of QA. The record says so.");
    await press("Accept");
    await press("Accept anyway");
    expect(sent()[0]?.path).toBe("/commands/decide");
  });

  it("is waiting for others after an own signature", async () => {
    await open({
      ...accept({
        state: "signed_by_one",
        rule: "each role signs",
        mayDecide: ["qa", "developer"],
        signatures: [signed("p1")],
      }),
      waitsForIds: ["p2"],
    });
    screen.getByText("Waiting for others");
    screen.getAllByText("You signed. Still needed: Kim");
    // "You" keeps the initials of the person.
    screen.getByRole("img", { name: "Robin" });
    no("Accept");
  });

  it("can be read offline and not answered", async () => {
    made = server("offline");
    await open(accept());
    expect(button("Accept")).toHaveProperty("disabled", true);
    screen.getByText("Waiting for a connection");
  });

  it("alone has no signers, roles or passing on", async () => {
    await open({ ...accept({ mayDecide: ["qa"] }), waitsForIds: [] }, alone);
    button("Accept");
    expect(screen.queryByRole("list", { name: "Who has signed" })).toBeNull();
    await more();
    expect(screen.queryByRole("menuitem", { name: /Pass on/ })).toBeNull();
    await userEvent.keyboard("{Escape}");
    await press("Who decides what");
    const panel = screen.getByRole("dialog");
    expect(within(panel).queryByText(/Owner|QA|Developer/)).toBeNull();
  });
});

describe("a yes", () => {
  it("sends the versions and commits as shown, once", async () => {
    let answer = (_: unknown) => {};
    made.world.reply = () => new Promise((done) => (answer = done));
    await open(accept());
    await press("Accept");
    const yes = button("Accept anyway");
    fireEvent.click(yes);
    fireEvent.click(yes);
    await wait();
    expect(sent()).toEqual([
      {
        path: "/commands/decide",
        body: { decisionId: "c1", answer: "yes", versions, commits },
      },
    ]);
    await act(async () => answer({ effect: "done" }));
  });

  it("asks for a reason when not ready", async () => {
    await open(accept({ notReadyBecause: "one check failed" }));
    screen.getByText(/one check failed/);
    await press("Accept with a reason");
    await press("Accept anyway");
    const field = screen.getByRole("textbox", { name: /Why is this fine/ });
    expect(document.activeElement).toBe(field);
    await press("Accept with a reason");
    screen.getByText("Write something first.");
    expect(sent()).toEqual([]);
    await type(/Why is this fine/, "It is a flaky one");
    await press("Accept with a reason");
    expect(sent()[0]?.body.note).toBe("It is a flaky one");
    expect(localStorage.length).toBe(0);
  });

  it("asks in other words about own work", async () => {
    made.world.answers["/tickets/1"] = { codeAuthorIds: ["p1"] };
    await open(accept());
    await press("Accept with a reason");
    await press("Accept anyway");
    screen.getByRole("textbox", { name: "Why is your own work right?" });
    await press("Cancel");
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(document.activeElement).toBe(button("Accept with a reason"));
  });

  it("says what the server refused, keeps the note and loads again", async () => {
    made.world.reply = async () => {
      throw new ApiError("out_of_date", "This has changed. Look again.");
    };
    await open(accept({ notReadyBecause: "late" }));
    await press("Accept with a reason");
    await press("Accept anyway");
    await type(/Why is this fine/, "Fine");
    made.world.asked.length = 0;
    await press("Accept with a reason");
    expect(screen.getByRole("alert").textContent).toBe(
      "This has changed. Look again.",
    );
    expect(made.world.asked.join()).toContain("/decisions?");
    expect(screen.getByRole("textbox")).toHaveProperty("value", "Fine");
  });

  it("is not offered while what it covers did not come", async () => {
    made.world.broken.add("/documents");
    await open(card("c1", "what", idea, { versions }));
    screen.getByRole("alert");
    screen.getByRole("heading", { name: "Question c1?" });
    expect(button("Yes, that is it")).toHaveProperty("disabled", true);
    button("Ask for changes");
  });
});

describe("asking for changes", () => {
  it("needs a note and takes the chosen stage", async () => {
    await open(
      card("c1", "what", idea, { versions, commits, backTo: ["prd", "map"] }),
    );
    await press("Ask for changes");
    expect(document.activeElement).toBe(
      screen.getByRole("textbox", { name: "What should change?" }),
    );
    await press("Send back");
    screen.getByText("Write something first.");
    await type("What should change?", "The total is wrong");
    await userEvent.click(screen.getByRole("radio", { name: /requirements/i }));
    await press("Send back");
    expect(sent()).toEqual([
      {
        path: "/commands/send-back",
        body: {
          decisionId: "c1",
          note: "The total is wrong",
          stage: "prd",
          versions,
          commits,
        },
      },
    ]);
  });

  it("puts what is not right into the note", async () => {
    made.world.answers["/documents"] = [requirements];
    await open(card("c1", "what", idea, { versions }));
    expect(screen.queryByText("Refunds exist")).toBeNull();
    await press("Not right");
    await press("Change it first");
    expect(screen.getByRole("textbox")).toHaveProperty(
      "value",
      "Not right: Tax is rounded per item.",
    );
    expect(sent()).toEqual([]);
  });

  it("reads a document", async () => {
    made.world.answers["/documents"] = [requirements];
    made.world.answers["/documents/d1"] = {
      ...requirements,
      content: "# Refunds\n\nThey go back to the **card**.",
    };
    await open(card("c1", "what", idea, { versions }));
    await press(/Read the document/);
    screen.getByRole("heading", { level: 2, name: "Refunds" });
    expect(screen.getByRole("dialog").textContent).not.toMatch(/#|\*/);
  });
});

describe("the price", () => {
  const tickets = [
    {
      id: "t1",
      ideaId: "3",
      number: "GA-1",
      title: "Ledger",
      state: "ready_for_plan",
      needsIds: [],
    },
    {
      id: "t2",
      ideaId: "3",
      number: "GA-2",
      title: "List",
      state: "ready_for_plan",
      needsIds: ["t1"],
    },
    {
      id: "t3",
      ideaId: "3",
      number: "GA-3",
      title: "Alerts",
      state: "waiting_for_screens",
      needsIds: [],
    },
  ];
  const plan = (part = {}) =>
    card("c1", "plan_price", idea, { mayDecide: ["developer"], ...part });

  beforeEach(() => {
    made.world.answers["/ideas/3"] = { id: "3" };
    made.world.answers["/tickets"] = tickets;
    made.world.answers["/costs/estimate"] = {
      range: { low: 25, high: 42 },
      noPrice: [],
    };
  });

  it("goes with the yes, with the tickets to try", async () => {
    await open(plan(), lead);
    screen.getByText("$25 to $42");
    screen.getByText("Waits for Ledger");
    screen.getByText("Waits for screens");
    screen.getByText("Starts now");
    await userEvent.click(
      screen.getByRole("radio", { name: "Only the risky ones" }),
    );
    screen.getByText(/What touches money/);
    await userEvent.click(button(/Decrease/));
    await press("Start the work for up to $40");
    expect(sent()[0]?.body).toMatchObject({ limit: 40, tries: "risky" });
  });

  it("is fixed once somebody signed", async () => {
    await open(
      plan({
        limit: 60,
        tries: "every",
        state: "signed_by_one",
        signatures: [signed("p3", "product")],
      }),
      lead,
    );
    no(/Decrease/);
    await press("Start the work for up to $60");
    expect(sent()[0]?.body).not.toHaveProperty("limit");
    expect(sent()[0]?.body).not.toHaveProperty("tries");
  });

  it("shows no money without the right to see it", async () => {
    const access = table();
    for (const role of accessDefaults.roles) {
      (access.costs as Record<string, string>)[role] = "off";
    }
    await open(plan(), person(["developer"], { access }));
    expect(document.body.textContent).not.toContain("$");
    await press("Start the work");
    expect(sent()[0]?.body).not.toHaveProperty("limit");
  });

  it("says when the price is not known", async () => {
    made.world.answers["/costs/estimate"] = {
      range: { low: 0, high: 0 },
      noPrice: ["some-model"],
    };
    await open(plan(), lead);
    screen.getByText("Estimate: price not known");
    screen.getByText(/For some of the work the price is not known/);
    expect(document.body.textContent).not.toContain("$0");
    button("Start the work");
  });
});

describe("other kinds", () => {
  it("takes a new limit for a budget", async () => {
    await open(
      card("c1", "budget", ticket, {
        money: { limit: 8, spent: 8, needed: 3, proposed: 11 },
      }),
    );
    screen.getByText("$8 of $8 used");
    screen.getByText("About $3 more is needed to finish.");
    await press(/Increase/);
    await press("Add $4");
    expect(sent()[0]?.body.limit).toBe(12);
  });

  it("needs an answer to every question", async () => {
    await open(
      card("c1", "questions", ticket, {
        questions: [
          { text: "One?", answers: [] },
          { text: "Two?", answers: ["No", "Later"] },
        ],
      }),
    );
    await type("One?", "Yes");
    await press("Send answers");
    screen.getByText("Write an answer.");
    expect(document.activeElement).toBe(
      screen.getByRole("textbox", { name: "Two?" }),
    );
    expect(sent()).toEqual([]);
    expect(localStorage.length).toBe(1);
    // An answer to choose from fills the field, and can still be changed.
    await press("Later");
    await press("No");
    expect(screen.getByRole("textbox", { name: "Two?" })).toHaveProperty(
      "value",
      "No",
    );
    await press("Send answers");
    expect(sent()[0]?.body.answer).toBe("Yes\nNo");
    no("Ask for changes");
  });

  it("asks one plain question", async () => {
    await open(card("c1", "questions", ticket));
    screen.getByRole("textbox", { name: "Question c1?" });
  });

  it("offers what a stuck card can do", async () => {
    await open(
      card("c1", "stuck", ticket, {
        options: [
          { key: "try_again", text: "Try again" },
          { key: "simpler", text: "Make it simpler" },
          { key: "skip", text: "Skip it" },
          { key: "help", text: "Get help" },
        ],
      }),
    );
    screen.getByText("With a hint from you, or a stronger model.");
    no("Ask for changes");
    await press("Try again");
    await type("A hint for the agent", "Use the other account");
    await press("Yes, try again");
    expect(sent()[0]?.body).toMatchObject({
      answer: "try_again",
      note: "Use the other account",
    });
  });
});

describe("what was tried", () => {
  const stuck = (part = {}) =>
    card("c1", "stuck", ticket, { facts: ["Nothing is in main."], ...part });
  const rows = (name: string) =>
    within(screen.getByRole("region", { name }))
      .getAllByRole("listitem")
      .map((row) => row.textContent);

  it("lists each try with what came of it, apart from the facts", async () => {
    await open(
      stuck({
        tried: [
          {
            what: "Sent the **payment**",
            result: "`test` refused",
            why: "failed",
          },
          { what: "A new account", why: "crashed" },
          { what: "A fresh start", why: "blocked" },
        ],
      }),
    );
    expect(rows("What was tried")).toEqual([
      "First try · Sent the paymenttest refusedFailed",
      "Second try · A new accountStopped by itself",
      "Third try · A fresh startDid not help",
    ]);
    expect(rows("What to know")).toEqual(["Nothing is in main."]);
  });

  it("shows only the facts without tries", async () => {
    await open(stuck());
    expect(rows("What was tried")).toEqual(["Nothing is in main."]);
    expect(screen.queryByRole("region", { name: "What to know" })).toBeNull();
  });
});

describe("after an answer", () => {
  const counting = (kind: DecisionKind, seconds = 8) =>
    card("c1", kind, ticket, {
      state: "done",
      signatures: [signed("p1")],
      effectiveAt: new Date(now.getTime() + seconds * 1000).toISOString(),
      waits: [],
    });

  it("counts down, with undo and start now", async () => {
    await open(counting("accept"));
    screen.getByText("Goes into main in 8 s");
    vi.setSystemTime(new Date(now.getTime() + 3000));
    await wait(300);
    screen.getByText("Goes into main in 5 s");
    await press("Undo");
    await press("Start now");
    expect(sent().map((s) => s.path)).toEqual([
      "/commands/take-back",
      "/commands/start-now",
    ]);
    vi.setSystemTime(new Date(now.getTime() + 9000));
    await wait(300);
    no("Undo");
    screen.getByText("Done");
  });

  it("has only undo for a small one", async () => {
    await open(counting("release"));
    button("Undo");
    no("Start now");
  });

  it("says what changed for a card that is gone", async () => {
    made.world.answers["/documents"] = [{ ...requirements, version: 3 }];
    await open(card("c1", "what", idea, { state: "void", versions }));
    screen.getByText("No longer valid");
    screen.getByText("Requirements is now v3");
    no("Yes, that is it");
  });

  it("says which of several ways was chosen, and what was said to it", async () => {
    await open(
      card("c1", "stuck", ticket, {
        state: "done",
        options: [
          { key: "try_again", text: "Try again" },
          { key: "skip", text: "Skip it" },
        ],
        answer: "try_again",
        signatures: [{ ...signed("p3"), note: "Look at the log" }],
        waits: [],
      }),
    );
    screen.getByText(/Noa\. Chosen: Try again\. “Look at the log”/);
  });

  it("says for whom somebody stood in", async () => {
    await open(
      accept({
        state: "signed_by_one",
        signatures: [{ ...signed("p3"), standingInFor: "p1" }],
      }),
    );
    screen.getByText(/signed for you/);
  });

  it("shows that it was sent back", async () => {
    await open(
      card("c1", "what", idea, {
        state: "sent_back",
        signatures: [signed("p3")],
        waits: [],
      }),
    );
    screen.getByText("Sent back");
    screen.getByText(/Sent back by Noa/);
  });
});

describe("more", () => {
  it("passes on to those who may decide", async () => {
    await open(accept({ mayDecide: ["developer"] }));
    await more("Pass on to someone…");
    const names = within(screen.getByRole("dialog"))
      .getAllByRole("button")
      .map((b) => b.textContent);
    expect(names).toEqual(["Uli · Developer", "Sam · Owner", ""]);
    await press("Uli · Developer");
    expect(sent()[0]).toEqual({
      path: "/commands/pass-on",
      body: { decisionId: "c1", personId: "p5" },
    });
    screen.getByText("Passed to Uli.");
  });

  it("reminds tomorrow at nine, and asks first only when it can", async () => {
    const ask = vi.fn();
    await open(accept(), me, { onAskFirst: ask });
    await more("Remind me tomorrow");
    expect(sent()[0]?.body.at).toBe(new Date(2026, 2, 11, 9, 0).toISOString());
    screen.getByText("You are reminded tomorrow at 09:00.");
    await more("Ask a question first");
    expect(ask).toHaveBeenCalled();
  });

  it("shows who passed it on and the reminder", async () => {
    const at = now.toISOString();
    await open(
      accept({
        passedOn: [{ byId: "p5", toId: "p1", at }],
        reminders: [{ personId: "p1", at, due: true }],
      }),
    );
    screen.getByText("Passed on by Uli to You");
    screen.getByText("You asked to be reminded of this.");
    await more();
    expect(screen.queryByRole("menuitem", { name: /Ask a/ })).toBeNull();
  });

  it("shows who decides what, with the rules of the app", async () => {
    made.world.answers["/apps"] = [
      {
        id: "a1",
        name: "Green",
        decisionRules: { release: { roles: ["qa"], rule: "one is enough" } },
      },
    ];
    await open(accept());
    await press("Who decides what");
    const panel = screen.getByRole("dialog");
    const rows = within(panel).getAllByRole("listitem");
    expect(rows).toHaveLength(decisionDefaults.decisions.length);
    const release = rows.find((r) => r.textContent?.startsWith("Release"));
    expect(release?.textContent).toContain("QA · one is enough");
    expect(release?.textContent).not.toContain("You");
    within(panel).getByText(/The Owner can stand in for any role/);
  });
});
