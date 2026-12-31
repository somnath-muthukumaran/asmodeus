// @vitest-environment jsdom
import type { ConflictCheck, ConflictFile } from "@asmodeus/contracts";
import { fireEvent, screen, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import { ApiError } from "../../../../../app/api.ts";
import { person, start } from "../../../../../app/testserver.ts";
import { SessionContext } from "../../../../../lib/session.ts";
import { show, wait } from "../../../../../parts/harness.tsx";
import { card } from "../../../testing.ts";
import { TicketPage } from "../../TicketPage.tsx";
import { world as made } from "../../testing.ts";
import { example } from "../example.ts";

const me = person(["developer"]);
const path = "src/ledger/entries.ts";
const file: ConflictFile = {
  path,
  kind: "meaning",
  ticket: "start\npay(amount)\n",
  main: "start\npay(later)\n",
  merged:
    "start\n<<<<<<< ticket\npay(amount)\n||||||| before\npay()\n=======\npay(later)\n>>>>>>> main\n",
  changedAt: "2026-03-09T09:40:00Z",
};
const both = "start\npay(amount)\npay(later)\n";

let world = made();

/** A ticket whose merge hit something, with a card for the person. */
function collided(files = [file], waits = ["p1"]) {
  const asked = card("c1", "t1", waits);
  Object.assign(asked.decision, {
    kind: "conflict",
    question: "How does this fit?",
    mayDecide: ["developer", "lead"],
    facts: files.map((one) => one.path),
    options: [{ key: "builder", text: "Let the Builder fix it" }],
  });
  world.server.cards = [asked];
  world.server.changes = {
    ...example(),
    state: "conflict",
    decisionId: "c1",
  };
  world.server.conflict = {
    conflict: { repositoryId: "repo1", main: "a".repeat(40), files },
    decisionId: "c1",
    mayCheck: waits.includes("p1"),
  };
  return asked.decision;
}

beforeEach(() => {
  localStorage.clear();
  world = made();
  collided();
});

async function open(who = me, more = "&conflict=1") {
  start(`/tickets/GA-1?tab=changes${more}`);
  const view = show(
    <SessionContext value={world.session}>
      <TicketPage />
    </SessionContext>,
    who,
  );
  await wait();
  await wait();
  return view;
}
const button = (name: string) =>
  screen.getByRole<HTMLButtonElement>("button", { name });
const none = (name: string | RegExp) =>
  expect(screen.queryByRole("button", { name })).toBeNull();
const press = async (name: string) => {
  await userEvent.click(button(name));
  await wait();
};
const code = async (who = me) => {
  const view = await open(who);
  await press("Show the code");
  return view;
};
const result = () => screen.getByRole<HTMLTextAreaElement>("textbox");
const write = async (value: string) => {
  fireEvent.change(result(), { target: { value } });
  await wait();
};
const checked = async (part: Partial<ConflictCheck>, text = both) => {
  world.server.conflict = {
    ...world.server.conflict,
    mayCheck: part.state !== "running",
    check: {
      state: "passed",
      personId: "p1",
      files: [{ path, text }],
      ...part,
    },
  };
  world.changed("job");
  await wait(150);
};
const sent = () => world.server.sent;

describe("the way to a conflict", () => {
  it("goes from the bar to both versions, and back", async () => {
    await open(me, "");
    // The card in the summary leads there too.
    button("See the conflict");
    await press("Open the conflict");
    expect(location.search).toBe("?tab=changes&conflict=1");
    const title = screen.getByRole("heading", {
      name: "This ticket and main changed the same code",
    });
    expect(document.activeElement).toBe(title);
    none("Open the conflict");
    await press("Back to the summary");
    screen.getByRole("heading", { name: "What changed" });
    expect(location.search).toBe("?tab=changes");
  });

  it("stands in the list of files", async () => {
    await code();
    const list = screen.getByRole("navigation", { name: "Changed files" });
    const entry = within(list).getByRole("button", { name: /Conflict$/ });
    expect(entry.textContent).toBe(`${path}Conflict`);
    expect(entry.getAttribute("aria-current")).toBe("true");
    await userEvent.click(within(list).getByRole("button", { name: /^Summ/ }));
    await wait();
    expect(screen.queryByRole("region", { name: "Merge conflict" })).toBeNull();
    await userEvent.click(entry);
    await wait();
    screen.getByRole("region", { name: "Merge conflict" });
  });

  it("is shown although nothing else has been saved", async () => {
    world.server.changes.jobs = [];
    await open();
    screen.getByRole("region", { name: "Merge conflict" });
  });

  it("goes back to the summary when it is over", async () => {
    await open();
    world.server.conflict = { mayCheck: false };
    world.server.changes.state = "writing";
    world.changed("decision");
    await wait(150);
    screen.getByRole("heading", { name: "What changed" });
  });

  it("says when it cannot be read", async () => {
    const read = world.session.api.request;
    world.session.api.request = (async (at: string, ...more: []) => {
      if (at.endsWith("/conflict")) throw new Error("Not now.");
      return read(at, ...more);
    }) as typeof read;
    await open();
    button("Try again");
  });
});

describe("both versions", () => {
  it("shows no file name and no code without technical details", async () => {
    await open();
    const page = screen.getByRole("region", { name: "Merge conflict" });
    expect(page.textContent).not.toMatch(/entries|pay\(/);
    button("Let the Builder fix it");
  });

  it("stand beside each other, with what differs", async () => {
    await code();
    const lines = (name: string) =>
      within(screen.getByRole("region", { name }))
        .getAllByRole("row")
        .slice(1)
        .map((row) => row.textContent);
    expect(lines("As this ticket has it")).toEqual([
      "1Samestart",
      "2+Differspay(amount)",
    ]);
    expect(lines("As main has it")).toEqual([
      "1Samestart",
      "2+Differspay(later)",
    ]);
    expect(result().value).toBe(both);
  });

  it("say why a file is not shown, and that it is not settled here", async () => {
    collided([
      file,
      { path: "logo.png", kind: "meaning", notShown: "It is a picture." },
    ]);
    await code();
    expect(document.body.textContent).toContain(
      "“logo.png” cannot be settled by hand here. It is a picture.",
    );
    expect(screen.queryByRole("textbox")).toBeNull();
    none("Check this result");
    await userEvent.click(screen.getByRole("button", { name: /^logo/ }));
    await wait();
    screen.getByText(/^It is a picture\./);
  });

  it("offer no agent for a file that none may change", async () => {
    const decision = collided([{ ...file, reserved: true }]);
    decision.options = [{ key: "merge_again", text: "Try the merge again" }];
    await code();
    none("Let the Builder fix it");
    screen.getByText(/No agent may change a file with rules/);
    button("Check this result");
  });
});

describe("a result by hand", () => {
  it("takes one side, both, or a text of its own", async () => {
    await code();
    const side = (name: string) =>
      userEvent.click(screen.getByRole("radio", { name }));
    await side("Only this ticket");
    expect(result().value).toBe("start\npay(amount)\n");
    screen.getByText(/drops what was merged/);
    await side("Only the merged one");
    expect(result().value).toBe("start\npay(later)\n");
    screen.getByText(/drops what the ticket did/);
    await write("start\npay(amount, later)\n");
    screen.getByText(/Edited by hand/);
    await press("Start over");
    expect(result().value).toBe(both);
    await write(`${both}<<<<<<< ticket\n`);
    screen.getByText("Conflict marks are still in the file.");
    expect(button("Check this result").disabled).toBe(true);
    await write(" ");
    expect(button("Check this result").disabled).toBe(true);
  });

  it("is checked first, and only then used", async () => {
    await code();
    await press("Check this result");
    expect(sent()).toEqual([
      {
        path: "/commands/check-conflict",
        method: "POST",
        body: expect.objectContaining({
          ticketId: "t1",
          decisionId: "c1",
          files: [{ path, text: both }],
        }),
      },
    ]);
    await checked({ state: "running" });
    screen.getByText("Checking types and tests with this result");
    await checked({ state: "failed" });
    screen.getByText(/Nothing is saved/);
    button("Check again");
    await checked({ state: "passed" });
    screen.getByText("Passed");
    await press("Use this result");
    // Nothing was said yes to before the second question.
    expect(sent()).toHaveLength(1);
    const dialog = within(screen.getByRole("dialog"));
    await userEvent.type(dialog.getByRole("textbox"), "Both hold");
    await userEvent.click(
      dialog.getByRole("button", { name: "Use this result" }),
    );
    await wait();
    expect(sent()[1]).toMatchObject({
      path: "/commands/decide",
      body: { decisionId: "c1", answer: "hand", note: "Both hold" },
    });
    screen.getByText("Conflict settled. The ticket runs its checks again.");
    expect(location.search).toBe("?tab=changes");
  });

  it("is checked again after each change", async () => {
    await code();
    await checked({ state: "passed" });
    button("Use this result");
    await write("start\npay(amount, later)\n");
    none("Use this result");
    button("Check this result");
  });

  it("is there again when somebody comes back", async () => {
    await checked({ state: "passed" }, "start\npay(mine)\n");
    await code();
    expect(result().value).toBe("start\npay(mine)\n");
    button("Use this result");
  });

  it("shows what failed, as text, and what was not run", async () => {
    await code();
    await checked({
      state: "failed",
      run: {
        repositoryId: "repo1",
        commit: "",
        outcome: "failed",
        known: [],
        unreliable: [],
        failure: {
          check: "Tests",
          happened: "<b>2</b> of 14 fail",
          expected: "",
          log: "",
          tried: [],
        },
      },
    });
    screen.getByText("<b>2</b> of 14 fail");
    await checked({
      state: "passed",
      run: {
        repositoryId: "repo1",
        commit: "",
        outcome: "not_run",
        reason: "No tests are known.",
        known: [],
        unreliable: [],
      },
    });
    screen.getByText("No tests are known.");
  });

  it("waits for the check of somebody else", async () => {
    await code();
    await checked({ state: "running", personId: "p2" }, "other\n");
    screen.getByText(/is being checked\. Wait for it first/);
    expect(button("Check this result").disabled).toBe(true);
  });

  it("keeps what was written when the check is refused", async () => {
    await code();
    await write("mine\n");
    world.server.no = new ApiError(
      "out_of_date",
      "This conflict is over. Look again.",
    );
    await press("Check this result");
    screen.getByRole("alert");
    expect(result().value).toBe("mine\n");
  });
});

describe("the Builder", () => {
  it("fixes it only after a yes, which can be taken back", async () => {
    world.server.after = ({ path: at }) =>
      at === "/commands/decide"
        ? {
            effect: "done",
            decision: {
              ...world.server.cards[0]?.decision,
              state: "done",
              effectiveAt: new Date(Date.now() + 60_000).toISOString(),
            },
          }
        : {};
    await open();
    await press("Let the Builder fix it");
    screen.getByText(/It is reviewed again before it merges/);
    await press("Cancel");
    expect(sent()).toEqual([]);
    await press("Let the Builder fix it");
    const dialog = within(screen.getByRole("dialog"));
    await userEvent.click(
      dialog.getByRole("button", { name: "Let the Builder fix it" }),
    );
    await wait();
    expect(sent()[0]).toMatchObject({
      path: "/commands/decide",
      body: { decisionId: "c1", answer: "builder" },
    });
    await press("Undo");
    expect(sent()[1]).toMatchObject({
      path: "/commands/take-back",
      body: { decisionId: "c1" },
    });
  });
});

describe("who may settle it", () => {
  it("shows others both versions, and whose Inbox it is in", async () => {
    collided([file], ["p2"]);
    await code(person(["qa"]));
    screen.getByText(
      "A developer or the Lead settles this. It is in their Inbox.",
    );
    none("Let the Builder fix it");
    none("Check this result");
    expect(result().readOnly).toBe(true);
  });

  it("can be read without a connection, and not answered", async () => {
    world = made("offline");
    collided();
    await code();
    expect(button("Let the Builder fix it").disabled).toBe(true);
    none("Check this result");
    expect(result().readOnly).toBe(true);
  });
});
