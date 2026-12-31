// @vitest-environment jsdom
import type { Me, ToolCheck, ToolChecks } from "@asmodeus/contracts";
import { act, screen, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type Api, ApiError } from "../../app/api.ts";
import { person, start } from "../../app/testserver.ts";
import { connectionOf } from "../../lib/connection.ts";
import { Outbox } from "../../lib/outbox.ts";
import { type Session, SessionContext } from "../../lib/session.ts";
import { frame, show, wait } from "../../parts/harness.tsx";
import { howTo } from "../../parts/tools/words.ts";
import { Setup } from "./Setup.tsx";

const shell = vi.hoisted(() => ({
  app: true,
  joinTeamServer: vi.fn(async (_address: string) => {}),
}));
vi.mock("../../shell/index.ts", async (original) => ({
  ...(await original<object>()),
  inApp: () => shell.app,
  joinTeamServer: shell.joinTeamServer,
}));

const fresh = person(["owner"], { organisation: false });
const owner = person(["owner"]);
const developer = person(["developer"]);

const works = (tool: string): ToolCheck => ({
  tool,
  state: "works",
  version: "2.0",
  models: ["Opus", "Sonnet"],
});

let checks: ToolCheck[];
let sent: { method: string; path: string; body: unknown }[];
let no: ApiError | undefined;
let down: boolean;

beforeEach(() => {
  start("/setup");
  checks = [];
  sent = [];
  no = undefined;
  down = false;
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const api = {
  request: async (
    path: string,
    { method = "GET", body }: { method?: string; body?: unknown } = {},
  ) => {
    if (method !== "GET") {
      sent.push({ method, path, body });
      if (no) throw no;
      if (path === "/tool-checks") {
        const { tools } = body as { tools: string[] };
        checks = [
          ...checks.filter((one) => !tools.includes(one.tool)),
          ...tools.map((tool): ToolCheck => ({ tool, state: "checking" })),
        ];
      }
      return {};
    }
    if (down) throw new ApiError("internal", "The server does not answer.");
    if (path === "/apps") return [];
    if (path === "/people") return [];
    return { tools: checks } satisfies ToolChecks;
  },
} as unknown as Api;

function open(who: Me = fresh, online = true) {
  const outbox = new Outbox(api, who.person.id, () => {});
  const session: Session = {
    api,
    connection: online
      ? { state: "online" }
      : connectionOf({ online: false, server: false, alone: false }),
    outbox,
    listen: () => () => {},
    last: new Map(),
  };
  return show(
    <SessionContext value={session}>
      <Setup />
    </SessionContext>,
    who,
  );
}
/** Opens the second step, as after a first visit. */
async function providers() {
  localStorage.setItem("asmodeus.prefs.p1", JSON.stringify({ setup: 1 }));
  const view = open(owner);
  await wait();
  return view;
}

const title = () => screen.getByRole("heading", { level: 1 }).textContent;
const button = (name: string | RegExp) =>
  screen.getByRole("button", { name }) as HTMLButtonElement;
const press = (name: string | RegExp) => userEvent.click(button(name));
const name = () => screen.getByLabelText("Organisation name");

describe("the organisation", () => {
  it("goes on once there is a name, and says what somebody mostly does", async () => {
    const view = open();
    expect(title()).toBe("Set up your organisation");
    expect(button("Continue").disabled).toBe(true);
    await userEvent.type(name(), "   ");
    expect(button("Continue").disabled).toBe(true);
    await userEvent.clear(name());
    await userEvent.type(name(), "Acme");
    await userEvent.click(screen.getByRole("radio", { name: "QA" }));
    screen.getByText("Your place is Inbox, with the tickets to try.");
    await press("Continue");
    await wait();
    expect(sent).toMatchObject([
      {
        method: "PUT",
        path: "/organisation",
        body: { name: "Acme", mostly: "qa" },
      },
    ]);
    view.as(owner);
    await wait();
    expect(title()).toBe("Connect the AI you already pay for");
  });

  it("keeps the text and says why when the server refuses", async () => {
    no = new ApiError("not_allowed", "Only an owner can do this.");
    open();
    await userEvent.type(name(), "Acme");
    await press("Continue");
    await wait();
    expect(screen.getByRole("alert").textContent).toContain("Only an owner");
    expect((name() as HTMLInputElement).value).toBe("Acme");
    expect(title()).toBe("Set up your organisation");
  });

  it("keeps what was typed while there is no connection", async () => {
    open(fresh, false);
    await userEvent.type(name(), "Acme");
    await press("Continue");
    await wait();
    expect(sent).toEqual([]);
    expect((name() as HTMLInputElement).value).toBe("Acme");
    expect(localStorage.getItem("asmodeus.draft.p1.setup/name")).toBe('"Acme"');
  });

  it("does not let everybody rename the one that is there", async () => {
    open(developer);
    expect((name() as HTMLInputElement).value).toBe("Acme Works");
    expect((name() as HTMLInputElement).readOnly).toBe(true);
    screen.getByText(/can change the name/);
  });
});

describe("the tools", () => {
  it("looks for all of them by itself, once", async () => {
    await providers();
    await wait();
    expect(sent).toEqual([
      {
        method: "POST",
        path: "/tool-checks",
        body: { tools: ["claude", "codex", "opencode"] },
      },
    ]);
    expect(screen.getAllByText("Checking")).toHaveLength(3);
    expect(button("Continue").disabled).toBe(true);
    expect(screen.queryByRole("button", { name: /Go on without/ })).toBeNull();
  });

  it("shows each state, and one that works is enough", async () => {
    checks = [
      works("claude"),
      { tool: "codex", state: "needs_sign_in", commands: ["codex login"] },
      { tool: "opencode", state: "not_installed", commands: ["a", "b"] },
    ];
    await providers();
    screen.getByText("Works");
    screen.getByText("Opus and Sonnet");
    screen.getByText("Installed, but not signed in");
    screen.getByText("Not installed on this computer");
    expect(sent).toEqual([]);
    await press("Continue");
    expect(title()).toBe("How do you want to start?");
  });

  it("shows how to sign in, copies the line and never runs it", async () => {
    checks = [
      works("claude"),
      { tool: "codex", state: "needs_sign_in", commands: ["codex login"] },
      works("opencode"),
    ];
    const copied = vi.fn(async () => {});
    vi.stubGlobal("navigator", {
      ...navigator,
      clipboard: { writeText: copied },
    });
    await providers();
    await press("How to sign in");
    expect(button("How to sign in").getAttribute("aria-expanded")).toBe("true");
    const steps = screen.getByRole("list", { name: "Codex, step by step" });
    within(steps).getByText(/Asmodeus never sees it/);
    await act(async () => within(steps).getByRole("button").click());
    expect(copied).toHaveBeenCalledWith("codex login");
    expect(sent).toEqual([]);
    await press("Check Codex again");
    await wait();
    expect(sent).toMatchObject([{ body: { tools: ["codex"] } }]);
    screen.getByText("Checking");
  });

  it("says what went wrong and goes on without AI", async () => {
    checks = [
      { tool: "claude", state: "failed", reason: "No answer came." },
      {
        tool: "codex",
        state: "failed",
        reason: "Blocked.",
        why: "Ubuntu blocks this at first.",
        commands: ["sudo true"],
      },
      { tool: "opencode", state: "not_installed" },
    ];
    await providers();
    screen.getByText("No answer came.");
    button("Try Claude Code again");
    await press("How to allow it");
    screen.getByText("Ubuntu blocks this at first.");
    expect(button("Continue").disabled).toBe(true);
    await press(/Go on without AI/);
    expect(title()).toBe("How do you want to start?");
  });

  it("offers to try again when the server does not answer", async () => {
    down = true;
    await providers();
    screen.getByText("The server does not answer.");
    down = false;
    checks = [works("claude"), works("codex"), works("opencode")];
    await press("Try again");
    await wait();
    expect(screen.getAllByText("Works")).toHaveLength(3);
  });

  it("asks again until the answer is there", async () => {
    checks = [
      { tool: "claude", state: "checking" },
      works("codex"),
      works("opencode"),
    ];
    await providers();
    checks = [works("claude"), works("codex"), works("opencode")];
    await wait(1100);
    expect(screen.getAllByText("Works")).toHaveLength(3);
  });
});

describe("the way", () => {
  it("comes back to the step that was open, and Skip ends it", async () => {
    checks = [works("claude"), works("codex"), works("opencode")];
    const view = await providers();
    await press("Back");
    expect(title()).toBe("Set up your organisation");
    await press("Continue");
    await wait();
    view.unmount();
    open(owner);
    await wait();
    expect(title()).toBe("Connect the AI you already pay for");
    await press("Skip to the app");
    expect(frame.address).toBe("/");
    expect(localStorage.getItem("asmodeus.prefs.p1")).not.toContain("setup");
  });
});

it("ends every how-to with checking again", () => {
  for (const state of ["not_installed", "needs_sign_in", "failed"] as const) {
    const steps = howTo({ tool: "codex", state, commands: ["one", "two"] });
    expect(steps.at(-1)?.text).toContain("Check again");
    expect(howTo({ tool: "codex", state })).toEqual([]);
  }
});

describe("how to start", () => {
  async function third(who: Me = owner) {
    localStorage.setItem("asmodeus.prefs.p1", JSON.stringify({ setup: 2 }));
    open(who);
    await wait();
  }
  const press = async (name: string) => {
    await userEvent.click(screen.getByRole("button", { name }));
    await wait();
  };

  it("leads to the page of a new app, and comes back to the code", async () => {
    await third();
    await press("We already have software");
    expect(frame.address).toBe("/new-app");
    expect(
      JSON.parse(localStorage.getItem("asmodeus.prefs.p1") ?? "{}").setup,
    ).toBe(3);
  });

  it("leads to something new", async () => {
    await third();
    await press("We are starting something new");
    expect(frame.address).toBe("/new-product");
  });

  it("keeps whom to invite, each with a role, and sums up", async () => {
    await third();
    await press("Skip for now");
    expect(title()).toBe("Invite your team");
    expect(document.body.textContent).toContain("sends no email");
    const keep = () =>
      screen.getByRole("button", { name: /^Keep/ }) as HTMLButtonElement;
    expect(keep().disabled).toBe(true);
    await userEvent.type(screen.getByLabelText("Email"), "kim@example");
    expect(keep().disabled).toBe(true);
    await userEvent.type(screen.getByLabelText("Email"), ".com");
    await press("Add another");
    await userEvent.type(screen.getByLabelText("Email 2"), "lee@example.com");
    await userEvent.click(
      screen.getAllByRole("radio", { name: "Design" })[1] as Element,
    );
    await press("Keep 2 invitations");
    expect(sent.at(-1)).toEqual({
      method: "POST",
      path: "/people/invites",
      body: {
        invites: [
          { email: "kim@example.com", role: "developer" },
          { email: "lee@example.com", role: "design" },
        ],
      },
    });
    expect(title()).toBe("Acme Works is ready");
    await press("Go to Home");
    expect(frame.address).toBe("/");
    expect(localStorage.getItem("asmodeus.prefs.p1")).not.toContain("setup");
  });

  it("can be done alone", async () => {
    await third();
    await press("Skip for now");
    await press("Skip for now");
    expect(document.body.textContent).toContain("Only you, for now");
    expect(sent.map((one) => one.path)).not.toContain("/people/invites");
  });

  it("says who can create apps to those who cannot", async () => {
    await third(developer);
    expect(document.body.textContent).toContain("can create apps.");
    expect(
      screen.queryByRole("button", { name: "We already have software" }),
    ).toBeNull();
  });
});

describe("a team that uses Asmodeus already", () => {
  const alone = person(["owner"], { organisation: false, alone: true });

  it("connects to its server, and says what is wrong with an address", async () => {
    open(alone);
    await press("My team already uses Asmodeus");
    const field = screen.getByLabelText("Address of your team server");
    expect(document.activeElement).toBe(field);
    expect(button("Connect").disabled).toBe(true);
    shell.joinTeamServer.mockRejectedValueOnce(
      "This is no address of a server.",
    );
    await userEvent.type(field, "http://team");
    await press("Connect");
    screen.getByText("This is no address of a server.");
    await userEvent.clear(field);
    await userEvent.type(field, "team.example.com{Enter}");
    expect(shell.joinTeamServer).toHaveBeenLastCalledWith("team.example.com");
  });

  it("is not offered in a team, or outside the app", async () => {
    open(owner).unmount();
    shell.app = false;
    open(alone);
    shell.app = true;
    expect(screen.queryByRole("button", { name: /already uses/ })).toBeNull();
  });
});

it("a person who joined only connects a provider, or does it later", async () => {
  localStorage.setItem(
    "asmodeus.prefs.p1",
    JSON.stringify({ setup: 1, joined: true }),
  );
  open(developer);
  await wait();
  expect(title()).toBe("Connect the AI you already pay for");
  expect(screen.queryByRole("list", { name: "Setup steps" })).toBeNull();
  await press("Later. I only read and decide");
  await wait();
  expect(title()).toBe("You joined Acme Works");
  screen.getByText("Your role is Developer. Home shows what waits for you.");
  await press("Go to Home");
  // The next time it is an ordinary Setup again.
  expect(localStorage.getItem("asmodeus.prefs.p1")).not.toContain("joined");
});
