// @vitest-environment jsdom
import type {
  ProviderList,
  ProviderRules,
  ToolCheck,
  UsagePanel,
} from "@asmodeus/contracts";
import { cleanup, screen, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type Api, ApiError } from "../../../app/api.ts";
import { person, table } from "../../../app/testserver.ts";
import { type Connection, connectionOf } from "../../../lib/connection.ts";
import { Outbox } from "../../../lib/outbox.ts";
import { type Session, SessionContext } from "../../../lib/session.ts";
import { show, wait } from "../../../parts/harness.tsx";
import { Providers } from "./Providers.tsx";
import { modelNames, moved, whenUsedUp } from "./words.ts";

const owner = person(["owner"]);
const alone = person(["owner"], { alone: true });
const none = { off: false, connected: 0, models: [], moves: [] };

const list = (): ProviderList => ({
  providers: [
    {
      key: "claude",
      off: false,
      connected: 1,
      models: [
        {
          model: "claude-opus-5-5",
          off: false,
          sizes: ["strong"],
          moves: [
            {
              agent: "planner",
              goesTo: { provider: "codex", model: "gpt-6-astra" },
            },
            { agent: "builder" },
          ],
        },
        { model: "claude-sonnet-5-5", off: false, sizes: [], moves: [] },
      ],
      moves: [
        {
          agent: "planner",
          goesTo: { provider: "codex", model: "gpt-6-astra" },
        },
      ],
    },
    { key: "codex", ...none },
    { key: "opencode", ...none },
  ],
  people: [
    {
      id: owner.person.id,
      name: "Ann Lee",
      roles: ["owner"],
      tools: [
        { tool: "claude", state: "connected" },
        { tool: "codex", state: "expired" },
      ],
      reminded: [],
    },
    {
      id: "p9",
      name: "Dan Ruiz",
      roles: ["developer"],
      tools: [{ tool: "claude", state: "expired" }],
      reminded: [],
    },
  ],
  rules: {
    whenUsedUp: "next",
    warnAt: 0.8,
    order: [],
    providersOff: [],
    modelsOff: [],
  },
});

/** A server that keeps what it is told, as the real one does. */
function made(state: Connection["state"] = "online") {
  const server = {
    list: list() as ProviderList | undefined,
    sent: [] as { method: string; path: string; body?: unknown }[],
    check: { tool: "claude", state: "works" } as ToolCheck,
    checked: [] as unknown[],
    no: undefined as ApiError | undefined,
  };
  const api = {
    request: async (
      path: string,
      { method = "GET", body }: { method?: string; body?: unknown } = {},
    ) => {
      if (path === "/tool-checks") {
        if (method === "POST") server.checked.push(body);
        return { tools: [server.check] };
      }
      if (path === "/usage")
        return {
          tools: [
            {
              provider: "claude",
              windows: [{ name: "Weekly", used: 0.58 }],
              today: {},
            },
          ],
          warnAt: 0.8,
        } as unknown as UsagePanel;
      if (!server.list) throw new ApiError("internal", "It broke.");
      const now = server.list;
      if (method !== "GET") {
        server.sent.push({ method, path, body });
        if (server.no) throw server.no;
      }
      if (path === "/provider-rules") {
        now.rules = body as ProviderRules;
        for (const row of now.providers) {
          row.off = now.rules.providersOff.includes(row.key);
          for (const one of row.models)
            one.off = now.rules.modelsOff.some((m) => m.model === one.model);
        }
        const { order } = now.rules;
        if (order.length)
          now.providers.sort(
            (a, b) => order.indexOf(a.key) - order.indexOf(b.key),
          );
        return structuredClone(now.rules);
      }
      const [, , key = "", what, id] = path.split("/");
      if (what === "reminders") {
        const one = now.people.find((p) => p.id === id);
        if (one) one.reminded = method === "PUT" ? [key] : [];
      }
      return structuredClone(now);
    },
  } as unknown as Api;
  const session: Session = {
    api,
    connection:
      state === "online"
        ? { state }
        : connectionOf({ online: false, server: false, alone: false }),
    outbox: new Outbox(api, "p1", () => {}),
    listen: () => () => {},
    last: new Map(),
  };
  return { server, session };
}

let world = made();
const open = async (at = "", me = owner) => {
  history.replaceState(null, "", `/settings/providers${at}`);
  show(
    <SessionContext value={world.session}>
      <Providers />
    </SessionContext>,
    me,
  );
  await wait();
};
const user = userEvent.setup();
const press = async (name: string | RegExp, role = "button") => {
  await user.click(screen.getByRole(role, { name }));
  await wait();
};
const last = () => world.server.sent.at(-1);
const rules = () => last()?.body as ProviderRules;
const question = () => screen.getByRole("alertdialog");
const agree = async () => {
  const buttons = within(question()).getAllByRole("button");
  await user.click(buttons.at(-1) as HTMLElement);
  await wait();
};

beforeEach(() => {
  localStorage.clear();
  world = made();
});
afterEach(cleanup);

describe("the list", () => {
  it("shows people, models, agents and order", async () => {
    await open();
    const text =
      screen.getByRole("group", { name: "Providers" }).textContent ?? "";
    for (const words of [
      "Claude Code",
      "You: Connected",
      "1 of 2",
      "2 of 2",
      "#1",
      "Codex",
      "You: Sign-in expired",
      "#3",
    ])
      expect(text).toContain(words);
    const beside = screen.getByRole("complementary", {
      name: "Preview of Claude Code",
    });
    for (const words of [
      "Opus 5.5, Sonnet 5.5",
      "Planner",
      "Tasks hand off to Codex",
      "58%",
    ])
      expect(beside.textContent).toContain(words);
  });

  it("leaves the people out for a person who works alone", async () => {
    await open("", alone);
    expect(screen.queryByText("People")).toBeNull();
    expect(screen.queryByText("The team")).toBeNull();
    cleanup();
    await open("?open=claude", alone);
    expect(screen.queryByRole("tab", { name: "People" })).toBeNull();
  });

  it("is loading, broken, and works again", async () => {
    world.server.list = undefined;
    await open();
    expect(screen.getByText("It broke.")).toBeTruthy();
    world.server.list = list();
    await press("Try again");
    expect(screen.getByRole("group", { name: "Providers" })).toBeTruthy();
  });

  it("changes nothing for those who may only look, and names who can", async () => {
    const access = table();
    access.settings = { owner: "edit", lead: "edit", qa: "view" };
    await open("?open=claude&tab=people", person(["qa"], { access }));
    expect(screen.getByText(/Owner or .*Lead can change this/)).toBeTruthy();
    const off = (name: string, role: string) =>
      (screen.getByRole(role, { name }) as HTMLButtonElement).disabled;
    expect(off("Allowed", "switch")).toBe(true);
    expect(off("Remind Dan Ruiz", "button")).toBe(true);
    cleanup();
    await open("", person(["qa"], { access }));
    expect(screen.queryByRole("button", { name: /Add a provider/ })).toBeNull();
  });

  it("changes nothing without the server", async () => {
    world = made("offline");
    world.session.last.set("/providers", list());
    await open("?open=claude");
    expect(
      (screen.getByRole("switch", { name: "Allowed" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
  });
});

describe("turning off", () => {
  it("lists which agents of a provider move to what, and takes it back", async () => {
    await open("?open=claude");
    await press("Allowed", "switch");
    expect(question().textContent).toContain("Running tasks finish.");
    expect(question().textContent).toContain("Planner to Codex · GPT-6-astra");
    expect(world.server.sent).toEqual([]);
    await agree();
    expect(rules().providersOff).toEqual(["claude"]);
    await press("Undo");
    expect(rules().providersOff).toEqual([]);
  });

  it("does the same for a model, and says when work would wait", async () => {
    await open("?open=claude&tab=models");
    await press("Opus 5.5", "switch");
    expect(question().textContent).toContain("Planner to Codex · GPT-6-astra");
    expect(question().textContent).toContain(
      "Builder: no model of this size is left",
    );
    await agree();
    expect(rules().modelsOff).toEqual([
      { provider: "claude", model: "claude-opus-5-5" },
    ]);
    // The last one stays.
    await press("Sonnet 5.5", "switch");
    expect(
      screen.getAllByText(/Turn Claude Code off instead/).length,
    ).toBeGreaterThan(0);
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("keeps the last provider on", async () => {
    const all = world.server.list as ProviderList;
    all.rules.providersOff = ["codex", "opencode"];
    for (const row of all.providers) row.off = row.key !== "claude";
    await open("?open=claude");
    await press("Allowed", "switch");
    expect(
      screen.getAllByText(/the only provider left on/).length,
    ).toBeGreaterThan(0);
    expect(world.server.sent).toEqual([]);
  });
});

describe("the people", () => {
  it("shows only how each one stands, and reminds once", async () => {
    await open("?open=claude&tab=people");
    expect(screen.getByText("Ann Lee (you)")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Remind Ann/ })).toBeNull();
    expect(screen.getByText("Sign-in expired")).toBeTruthy();
    await press("Remind Dan Ruiz");
    expect(last()).toMatchObject({
      method: "PUT",
      path: "/providers/claude/reminders/p9",
    });
    expect(
      (
        screen.getByRole("button", {
          name: "Dan Ruiz was reminded",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    await press("Undo");
    expect(last()?.method).toBe("DELETE");
  });
});

describe("the connection", () => {
  it("starts no check by itself, because each one uses a plan", async () => {
    world.server.check = { tool: "codex", state: "works" };
    await open("?open=claude");
    expect(screen.getByText(/Not checked since/)).toBeTruthy();
    expect(world.server.checked).toEqual([]);
    await press("Check Claude Code");
    expect(world.server.checked).toEqual([{ tools: ["claude"] }]);
  });

  for (const [state, words] of [
    ["checking", "Checking"],
    ["works", "Works"],
    ["not_installed", "Not installed on this computer"],
    ["needs_sign_in", "Installed, but not signed in"],
  ] as const) {
    it(`says ${state}`, async () => {
      world.server.check = { tool: "claude", state };
      await open("?open=claude");
      expect(screen.getByText(words)).toBeTruthy();
    });
  }
});

describe("the limits", () => {
  it("sets what happens when a plan is used up, the warning and the order", async () => {
    await open("?open=claude&tab=limits");
    await press(/Pause and ask/, "radio");
    expect(rules().whenUsedUp).toBe("ask");
    await press("Warn at 80%");
    await user.click(screen.getByText("65%"));
    await wait();
    expect(rules().warnAt).toBe(0.65);
    await press("Move Claude Code down");
    expect(rules().order).toEqual(["codex", "claude", "opencode"]);
    expect(screen.getByText("There is no profile yet.")).toBeTruthy();
  });
});

describe("a profile", () => {
  it("is added, says that no work goes to it, gets a cap and is removed", async () => {
    await open();
    await press(/Add a provider/);
    await press(/^Codex/, "menuitem");
    await user.type(
      screen.getByRole("textbox", { name: "Endpoint" }),
      "https://ai.example.com",
    );
    await press("Add profile");
    expect(rules().profiles).toMatchObject([
      {
        name: "Codex · Work",
        base: "codex",
        endpoint: "https://ai.example.com",
      },
    ]);
    const key = rules().profiles?.[0]?.key;
    cleanup();
    await open("?open=claude&tab=limits");
    const field = screen.getByLabelText("Each person, a month, in dollars");
    await user.clear(field);
    await user.type(field, "80{Enter}");
    await wait();
    expect(rules().caps).toEqual({ personUSD: 80, organisationUSD: 400 });
    cleanup();
    await open(`?open=${key}`);
    expect(screen.getByText(/no work goes to it/)).toBeTruthy();
    await press("Remove");
    await agree();
    expect(rules().profiles).toEqual([]);
  });

  it("keeps what was typed when the server refuses it", async () => {
    world.server.no = new ApiError("invalid", "An endpoint holds no key.");
    await open();
    await press(/Add a provider/);
    await press(/^Codex/, "menuitem");
    const field = screen.getByRole("textbox", { name: "Endpoint" });
    await user.type(field, "https://a.example.com?key=1");
    await press("Add profile");
    expect(screen.getByText("An endpoint holds no key.")).toBeTruthy();
    expect((field as HTMLInputElement).value).toContain("key=1");
  });
});

describe("the words", () => {
  it("tells models apart that read the same", () => {
    const names = modelNames(
      ["claude-opus-5-5", "claude-opus-5-5-20260101", "claude-haiku-5-5"],
      false,
    );
    expect([...names.values()]).toEqual([
      "Opus 5.5 (claude-opus-5-5)",
      "Opus 5.5 (claude-opus-5-5-20260101)",
      "Haiku 5.5",
    ]);
  });

  it("moves one step, and not over the end", () => {
    expect(moved(["a", "b", "c"], "b", -1)).toEqual(["b", "a", "c"]);
    expect(moved(["a", "b"], "b", 1)).toEqual(["a", "b"]);
  });

  it("names the next tool that is on", () => {
    const all = list();
    (all.providers[1] as { off: boolean }).off = true;
    expect(whenUsedUp(all, "claude")).toBe("Tasks hand off to OpenCode");
    expect(whenUsedUp(all, "opencode")).toBe("Tasks hand off to Claude Code");
    all.rules.whenUsedUp = "ask";
    expect(whenUsedUp(all, "claude")).toBe("Tasks pause and ask their owner");
  });
});
