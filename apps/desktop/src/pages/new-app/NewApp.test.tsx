// @vitest-environment jsdom
import type { Connection, FoundRepository, Me } from "@asmodeus/contracts";
import { act, cleanup, screen, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type Api, ApiError } from "../../app/api.ts";
import { person, start } from "../../app/testserver.ts";
import { connectionOf } from "../../lib/connection.ts";
import { Outbox } from "../../lib/outbox.ts";
import { type Session, SessionContext } from "../../lib/session.ts";
import { frame, show, wait } from "../../parts/harness.tsx";
import { NewApp } from "./NewApp.tsx";
import { keyFrom } from "./words.ts";

const shell = vi.hoisted(() => ({
  inApp: true,
  chooseFolder: vi.fn(),
  openAddress: vi.fn(),
}));
vi.mock("../../shell/index.ts", () => ({
  canChooseFolder: () => shell.inApp,
  chooseFolder: shell.chooseFolder,
  openAddress: shell.openAddress,
}));

const owner = person(["owner"]);
const developer = person(["developer"]);

const repo = (
  key: string,
  part: Partial<FoundRepository> = {},
): FoundRepository => ({
  key,
  name: key,
  place: `/work/${key}`,
  git: "ready",
  unsaved: 0,
  mainBranch: "main",
  commit: "abc",
  languages: ["Go"],
  protectedFiles: [],
  hasTests: true,
  hasRules: true,
  run: { kind: "command", start: `go run ./${key}`, settings: [] },
  missing: [],
  ...part,
});

const found = (
  repositories: FoundRepository[],
  part: Partial<Connection> = {},
): Connection => ({
  id: "c1",
  from: "~/work",
  state: "found",
  repositories,
  ...part,
});

let sent: { method: string; path: string; body: unknown }[];
/** What the server holds. */
let held: Connection | undefined;
/** What it holds after the next step. */
let next: Partial<Connection>[];
let no: ApiError | undefined;
let apps: unknown[];
let people: unknown[];
let cards: unknown[];

const gone = () => new ApiError("not_found", "This is not here any more.");

const api = {
  request: async (
    path: string,
    { method = "GET", body }: { method?: string; body?: unknown } = {},
  ) => {
    if (path === "/apps" && method === "GET") return apps;
    if (path === "/people") return people;
    if (path === "/inbox") return { cards: [...cards], news: [] };
    if (method === "GET") {
      if (!held) throw gone();
      return held;
    }
    sent.push({ method, path, body });
    if (no) throw no;
    if (method === "DELETE") {
      held = undefined;
      return undefined;
    }
    if (path === "/app-requests") {
      const { text } = body as { text: string };
      cards.push({
        decision: { kind: "app", itemId: "p1", state: "waiting", reason: text },
      });
      return cards.at(-1);
    }
    if (path === "/apps") return { id: "a2", name: "Billing", key: "BIL" };
    if (path !== "/connections" && !held) throw gone();
    held = { ...(held ?? found([])), ...next.shift() };
    return held;
  },
} as unknown as Api;

beforeEach(() => {
  start("/new-app");
  sent = [];
  held = undefined;
  next = [];
  no = undefined;
  apps = [{ id: "a1", name: "Payments", key: "PAY", archived: false }];
  people = [
    { id: "p1", name: "Robin Vale", roles: ["owner"], status: "active" },
    { id: "p2", name: "Dan Ruiz", roles: ["qa"], status: "active" },
    { id: "p3", name: "Lee Gone", roles: ["lead"], status: "deactivated" },
  ];
  cards = [];
  shell.inApp = true;
  shell.chooseFolder.mockReset();
  shell.openAddress.mockReset();
});
afterEach(async () => {
  // What leaving a page sends stays in its own test.
  cleanup();
  await wait();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function session(who: Me, online: boolean): Session {
  return {
    api,
    connection: online
      ? { state: "online" }
      : connectionOf({ online: false, server: false, alone: false }),
    outbox: new Outbox(api, who.person.id, () => {}),
    listen: () => () => {},
    last: new Map(),
  };
}

async function open(who: Me = owner, online = true) {
  const view = show(
    <SessionContext value={session(who, online)}>
      <NewApp />
    </SessionContext>,
    who,
  );
  await wait();
  return view;
}

const title = () => screen.getByRole("heading", { level: 1 }).textContent;
const text = () => document.body.textContent;
const button = (name: string | RegExp) =>
  screen.getByRole("button", { name }) as HTMLButtonElement;
const field = (name: string) =>
  screen.getByRole("textbox", { name }) as HTMLInputElement;
const press = async (name: string | RegExp) => {
  await userEvent.click(button(name));
  await wait();
};
const tick = async (name: string | RegExp, role = "checkbox") => {
  await userEvent.click(screen.getByRole(role, { name }));
  await wait();
};
const draft = () =>
  JSON.parse(localStorage.getItem("asmodeus.draft.p1.new-app") ?? "{}");

/** As after an earlier visit, with the code already looked at. */
async function at(
  step: number,
  connection: Connection | null = found([repo("api")]),
  who: Me = owner,
) {
  held = connection ?? undefined;
  localStorage.setItem(
    "asmodeus.draft.p1.new-app",
    JSON.stringify({
      step,
      name: "Billing",
      from: "~/work",
      connection: "c1",
      strategy: step > 2 ? "production" : "",
    }),
  );
  return open(who);
}

describe("the name", () => {
  it("makes a key from the name until the key is edited", async () => {
    await open();
    expect(title()).toBe("Name your app");
    expect(button("Continue").disabled).toBe(true);
    await userEvent.type(field("Name"), "Billing");
    expect(text()).toContain("Step 1 of 5");
    expect(field("Key").value).toBe("BIL");
    expect(text()).toContain("Tickets will be BIL-1, BIL-2 and so on.");
    await userEvent.clear(field("Key"));
    await userEvent.type(field("Key"), "bx9");
    await userEvent.type(field("Name"), " Service");
    expect(field("Key").value).toBe("BX");
    await userEvent.type(field("Name"), "{Enter}");
    expect(title()).toBe("Where does its code live?");
    expect(document.activeElement?.textContent).toBe(title());
  });

  it("takes no name or key that another app has", async () => {
    await open();
    await userEvent.type(field("Name"), "payments");
    expect(text()).toContain("There is already an app with this name.");
    await userEvent.clear(field("Key"));
    await userEvent.type(field("Key"), "PAY");
    expect(text()).toContain("PAY is already used by another app.");
    await userEvent.clear(field("Name"));
    await userEvent.type(field("Name"), "Shop");
    await userEvent.clear(field("Key"));
    await userEvent.type(field("Key"), "IDEA");
    expect(text()).toContain("Two to four capital letters.");
    expect(button("Continue").disabled).toBe(true);
  });

  it("takes initials of several words", () => {
    expect(keyFrom("Partner onboarding tool now")).toBe("POT");
    expect(keyFrom("Billing")).toBe("BIL");
  });

  it("keeps what was typed", async () => {
    const view = await open();
    await userEvent.type(field("Name"), "Billing");
    view.unmount();
    await open();
    expect(field("Name").value).toBe("Billing");
    expect(text()).toContain("You wrote this earlier");
    await press("Start again");
    expect(field("Name").value).toBe("");
  });

  it("lets who may not create one ask for it, once", async () => {
    await open(developer);
    expect(title()).toBe("Ask for a new app");
    expect(text()).toContain("can create apps. Tell them what you need.");
    expect(button("Send the request").disabled).toBe(true);
    await userEvent.type(
      field("Which app do you need, and what for?"),
      " Tax reports ",
    );
    no = new ApiError("internal", "It broke.");
    await press("Send the request");
    expect(text()).toContain("It broke.");
    no = undefined;
    await press("Send the request");
    expect(sent.at(-1)).toEqual({
      method: "POST",
      path: "/app-requests",
      body: { text: "Tax reports" },
    });
    expect(title()).toBe("Your request is on its way");
    expect(text()).toContain("Tax reports");
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(localStorage.getItem("asmodeus.draft.p1.app-request")).toBeNull();
  });

  it("says when there is no connection", async () => {
    await open(owner, false);
    expect(text()).toContain("You can go on when it is back.");
  });
});

describe("finding the code", () => {
  const typed = async (who = owner) => {
    localStorage.setItem(
      "asmodeus.draft.p1.new-app",
      JSON.stringify({ step: 1, name: "Billing" }),
    );
    return open(who);
  };

  it("takes a folder from the dialog of the system", async () => {
    await typed();
    shell.chooseFolder.mockResolvedValue("/work/billing");
    await press("Choose a folder");
    expect(field("Folder").value).toBe("/work/billing");
    shell.chooseFolder.mockResolvedValue(undefined);
    await press("Choose a folder");
    expect(field("Folder").value).toBe("/work/billing");
  });

  it("has no folder button outside the app, or for an address", async () => {
    shell.inApp = false;
    const view = await typed();
    expect(screen.queryByRole("button", { name: "Choose a folder" })).toBe(
      null,
    );
    view.unmount();
    shell.inApp = true;
    await typed();
    await tick("The address of a repository", "radio");
    expect(field("Address")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Choose a folder" })).toBe(
      null,
    );
  });

  it("looks, and can be cancelled", async () => {
    await typed();
    next = [{ state: "looking" }];
    await userEvent.type(field("Folder"), "~/work");
    await press("Look at the code");
    expect(sent[0]).toEqual({
      method: "POST",
      path: "/connections",
      body: { from: "~/work" },
    });
    expect(text()).toContain(
      "Looking for repositories, languages and start commands",
    );
    await press("Cancel");
    expect(sent.at(-1)).toMatchObject({
      method: "DELETE",
      path: "/connections/c1",
    });
    expect(field("Folder").value).toBe("~/work");
  });

  it("asks again while it looks, and shows what it found", async () => {
    await typed();
    next = [{ state: "looking" }];
    await userEvent.type(field("Folder"), "~/work");
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await userEvent.click(button("Look at the code"));
    held = found([repo("api"), repo("web"), repo("jobs")]);
    await act(() => vi.advanceTimersByTimeAsync(1100));
    expect(text()).toContain("I found three repositories");
    expect(text()).toContain("Starts with: go run ./web");
  });

  it("shows why there is no access", async () => {
    await typed();
    next = [{ state: "failed", reason: "You have no access to it." }];
    await userEvent.type(field("Folder"), "~/secret");
    await press("Look at the code");
    expect(text()).toContain("You have no access to it.");
    expect(button("Continue").disabled).toBe(true);
    expect(text()).toContain("Look at the code to go on.");
  });

  it("shows the state of each repository", async () => {
    await at(
      1,
      found([
        repo("api"),
        repo("mail", { missing: [{ name: "Java", command: "brew x" }] }),
        repo("old", { git: "none" }),
        repo("pay", { belongsTo: "a1" }),
      ]),
    );
    for (const word of [
      "Ready",
      "Java is missing",
      "No Git",
      "Belongs to Payments",
    ]) {
      expect(screen.getByText(word)).toBeTruthy();
    }
    expect(
      (screen.getByRole("checkbox", { name: "pay" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    expect(text()).toContain("Install Java and check again");
    await tick("mail");
    expect(screen.getByText("Left out")).toBeTruthy();
    expect(text()).toContain("Start Git for old, or leave it out.");
    await tick("old");
    expect(button("Continue").disabled).toBe(false);
    await tick("api");
    expect(text()).toContain("Keep at least one repository.");
  });

  it("names a missing tool, copies the command and checks again", async () => {
    await at(
      1,
      found([repo("mail", { missing: [{ name: "Java", command: "brew x" }] })]),
    );
    const write = vi.fn();
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: write },
    });
    await press("Copy");
    expect(write).toHaveBeenCalledWith("brew x");
    next = [{ repositories: [repo("mail")] }];
    await press("Check again");
    expect(sent.at(-1)?.body).toEqual({ do: "look" });
    expect(screen.getByText("Ready")).toBeTruthy();
  });

  it("starts Git and saves changes on a branch", async () => {
    await at(
      1,
      found([repo("old", { git: "none" }), repo("web", { unsaved: 4 })]),
    );
    expect(text()).toContain("Files that look like secrets are left out.");
    expect(text()).toContain("4 changed files are not in it.");
    next = [{}, { saved: "saved-work" }];
    await press("Start Git and save everything as the first commit");
    await press("Save them on a branch");
    expect(sent.map((one) => one.body)).toEqual([
      { do: "begin_git", key: "old" },
      { do: "save_changes", key: "web" },
    ]);
    expect(text()).toContain("Saved on the branch saved-work.");
  });

  it("says that it is gone, and looks again", async () => {
    await at(2, null);
    expect(title()).toBe("Where does its code live?");
    expect(text()).toContain("What was found here is gone.");
    next = [found([repo("api")])];
    await press("Look at the code");
    expect(text()).toContain("I found one repository");
  });

  it("forgets the connection when the page is left", async () => {
    const view = await at(1);
    view.unmount();
    await wait();
    expect(sent).toEqual([
      { method: "DELETE", path: "/connections/c1", body: undefined },
    ]);
    expect(draft()).toMatchObject({ name: "Billing", connection: "" });
  });

  it("keeps it when the page only comes anew", async () => {
    held = found([repo("api")]);
    localStorage.setItem(
      "asmodeus.draft.p1.new-app",
      JSON.stringify({ step: 1, connection: "c1" }),
    );
    show(
      <StrictMode>
        <SessionContext value={session(owner, true)}>
          <NewApp />
        </SessionContext>
      </StrictMode>,
      owner,
    );
    await wait();
    expect(sent).toEqual([]);
  });
});

describe("how it starts", () => {
  const started = (part: Partial<Connection["start"]> = {}): Connection =>
    found([repo("api")], {
      state: "started",
      start: {
        done: true,
        address: "http://localhost:4000",
        parts: [
          {
            key: "api",
            went: "started",
            tests: { outcome: "failed", passed: 412, failed: ["a", "b", "c"] },
          },
        ],
        ...part,
      },
    });

  it("starts once, and shows what happens", async () => {
    await at(
      1,
      found([
        repo("api", {
          run: { kind: "command", start: "go run .", settings: ["DB_URL"] },
        }),
      ]),
    );
    expect(text()).toContain("may not start without these settings: DB_URL.");
    expect(text()).toContain("You can go on without a start.");
    expect(button("Continue").disabled).toBe(false);
    next = [
      {
        state: "starting",
        start: { done: false, doing: "Installing", parts: [] },
      },
    ];
    await press("Start it once");
    expect(sent.at(-1)?.body).toEqual({
      do: "start",
      run: [
        {
          key: "api",
          run: { kind: "command", start: "go run .", settings: ["DB_URL"] },
        },
      ],
    });
    expect(text()).toContain("Installing");
    next = [{ state: "found", start: undefined as never }];
    await press("Stop it");
    expect(sent.at(-1)?.body).toEqual({ do: "stop" });
  });

  it("says how it went, and asks whether that is how it starts", async () => {
    await at(1, started());
    expect(text()).toContain(
      "412 tests pass. 3 fail already, and agents are not blamed for them.",
    );
    expect(text()).toContain("Others on the same network may reach it");
    await press("Open it in the browser");
    expect(shell.openAddress).toHaveBeenCalledWith("http://localhost:4000");
    await press("Yes");
    expect(text()).toContain("You said that this is how it starts.");
  });

  it("says that tests pass, also where nobody counted them", async () => {
    await at(
      1,
      started({
        parts: [
          {
            key: "api",
            went: "started",
            tests: { outcome: "passed", failed: [] },
          },
        ],
      }),
    );
    expect(text()).toContain("Its tests pass.");
  });

  it("takes corrections and starts again", async () => {
    await at(1, started());
    await press("No, change it");
    await userEvent.clear(field("How to start"));
    await userEvent.type(field("How to start"), "make run");
    next = [{}];
    await press("Save and start");
    expect(sent.at(-1)?.body).toEqual({
      do: "start",
      run: [
        {
          key: "api",
          run: { kind: "command", start: "make run", settings: [] },
        },
      ],
    });
  });

  it("starts what a person typed where nothing was found", async () => {
    const one = started();
    one.repositories = [
      repo("api", { run: { kind: "tests_only", settings: [] } }),
    ];
    await at(1, one);
    await press("No, change it");
    await userEvent.type(field("How to start"), "make run");
    next = [{}];
    await press("Save and start");
    expect(sent.at(-1)?.body).toMatchObject({
      run: [{ run: { kind: "opens", start: "make run" } }],
    });
  });

  it("shows the plain reason and folds the last lines", async () => {
    await at(
      1,
      started({
        address: undefined as never,
        testsOnly: "It is a library.",
        parts: [
          {
            key: "api",
            went: "failed",
            problem: "The port was taken.",
            lines: ["listen: in use"],
            tests: { outcome: "did_not_run", failed: [] },
          },
        ],
      }),
    );
    expect(text()).toContain("Nothing was started: It is a library.");
    expect(text()).toContain("The port was taken.");
    expect(text()).toContain("The tests did not run.");
    expect(text()).not.toContain("listen: in use");
    await press("Technical details of api");
    expect(text()).toContain("listen: in use");
  });

  it("offers tests and rules, and chooses neither by itself", async () => {
    await at(
      1,
      found([
        repo("api", { hasTests: false, hasRules: false, rules: "# Rules" }),
        repo("web"),
      ]),
    );
    expect(text()).toContain("web has its own rules for agents.");
    const tests = screen.getByRole("checkbox", {
      name: "Add a small basic set of tests as the first ticket",
    });
    const rules = screen.getByRole("checkbox", {
      name: "Add this AGENTS.md to api",
    });
    expect(tests.getAttribute("aria-checked")).toBe("false");
    expect(rules.getAttribute("aria-checked")).toBe("false");
    await press("Proposed AGENTS.md for api");
    expect(text()).toContain("# Rules");
  });
});

describe("strategy and review", () => {
  it("chooses nothing by itself", async () => {
    await at(2);
    expect(text()).toContain("one Reviewer for a normal ticket, three");
    expect(
      screen
        .getAllByRole("radio")
        .every((one) => one.getAttribute("aria-checked") === "false"),
    ).toBe(true);
    expect(button("Continue").disabled).toBe(true);
    await tick("Customers depend on it", "radio");
    expect(text()).toContain("would cost more than $");
    await press("Continue");
    expect(title()).toBe("Who works in it?");
  });

  it("needs somebody who can approve plans", async () => {
    await at(3);
    const me = screen.getByRole("checkbox", { name: "Robin Vale (you)" });
    expect(me.getAttribute("aria-checked")).toBe("true");
    expect(text()).not.toContain("Lee Gone");
    await tick("Dan Ruiz");
    expect(button("Continue").disabled).toBe(false);
    cleanup();
    people = people.map((one) => ({ ...(one as object), roles: ["qa"] }));
    await open();
    expect(text()).toMatch(/Add .*Owner.*, so that somebody can approve plans/);
    expect(button("Continue").disabled).toBe(true);
  });

  it("asks nobody about people who works alone", async () => {
    await at(3, undefined, person(["owner"], { alone: true }));
    expect(title()).toBe("Check and create");
    expect(text()).toContain("Step 4 of 4");
    expect(screen.queryByRole("button", { name: "Change people" })).toBeNull();
  });

  it("creates the app and opens it", async () => {
    await at(
      4,
      found([
        repo("api", { hasRules: false, rules: "# Rules" }),
        repo("web", { hasTests: false }),
      ]),
    );
    await press("Change strategy");
    expect(title()).toContain("trying something out");
    await press("Continue");
    await tick("Dan Ruiz");
    await press("Continue");
    await press("Create");
    expect(sent.at(-1)).toEqual({
      method: "POST",
      path: "/apps",
      body: {
        name: "Billing",
        key: "BIL",
        strategy: "production",
        connectionId: "c1",
        peopleIds: ["p1", "p2"],
        repositories: [
          { key: "api", run: repo("api").run },
          { key: "web", run: repo("web").run },
        ],
        addRules: [],
        addTests: false,
        calls: [],
      },
    });
    expect(title()).toBe("Billing is ready");
    expect(text()).toContain("2 people");
    button("Open its settings");
    // Reading the code is offered, and does not begin by itself.
    screen.getByRole("button", { name: "Let agents read the code" });
    await press("Open it");
    expect(location.pathname).toBe("/");
    const prefs = JSON.parse(localStorage.getItem("asmodeus.prefs.p1") ?? "{}");
    expect(prefs.app).toBe("a2");
    expect(prefs.setup).toBeUndefined();
    expect(localStorage.getItem("asmodeus.draft.p1.new-app")).toBeNull();
    expect(frame.address).toBe("/");
  });

  it("goes on with setup when it was begun there", async () => {
    localStorage.setItem("asmodeus.prefs.p1", JSON.stringify({ setup: 3 }));
    await at(4, found([repo("api")]));
    await press("Create");
    await press("Go on with setup");
    expect(frame.address).toBe("/setup");
    expect(
      JSON.parse(localStorage.getItem("asmodeus.prefs.p1") ?? "{}"),
    ).toMatchObject({ setup: 4, app: "a2" });
  });

  it("creates it with the calls that were not left out", async () => {
    const call = { caller: "web", called: "api", names: [] };
    const address = { ...call, kind: "openapi" as const, file: "openapi.yaml" };
    const events = {
      caller: "jobs",
      called: "api",
      kind: "events" as const,
      file: "bus.go",
      names: ["order.paid", "order.sent"],
    };
    const calls = [address, events, { ...address, called: "old" }];
    held = found(
      [
        repo("api"),
        repo("web"),
        repo("jobs"),
        repo("old", { belongsTo: "a1" }),
      ],
      { calls },
    );
    await at(1, held);
    const map = screen.getByRole("region", { name: "Who calls whom" });
    expect(map.textContent).toContain(
      "web → api web address, described in openapi.yaml",
    );
    expect(map.textContent).toContain("messages: order.paid, order.sent");
    // Another app can be called, and stays as it is.
    expect(within(map).getAllByRole("listitem")).toHaveLength(3);
    expect(map.textContent).toMatch(/web → old \(.+\) web address/);
    await press("Leave out: web calls api");
    button("Take back in: web calls api");
    cleanup();
    localStorage.setItem(
      "asmodeus.draft.p1.new-app",
      JSON.stringify({ ...draft(), step: 4, strategy: "production" }),
    );
    await open();
    await press("Create");
    expect(sent.at(-1)?.body).toMatchObject({
      calls: [events, { ...address, called: "old" }],
    });
  });

  it("goes back to the code when the connection is gone", async () => {
    await at(4);
    no = gone();
    await press("Create");
    expect(title()).toBe("Where does its code live?");
    expect(text()).toContain("What was found here is gone.");
  });

  it("shows why it was not made", async () => {
    await at(4);
    no = new ApiError("invalid", "api belongs to another app already.");
    await press("Create");
    expect(text()).toContain("api belongs to another app already.");
  });
});
