// @vitest-environment jsdom
import {
  type AiTeamChange,
  agentDefaults,
  type Me,
  type NewSkill,
  type SkillChange,
  type SkillLine,
  type SkillPage,
  type TeamAgent,
} from "@asmodeus/contracts";
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { afterEach, expect, it } from "vitest";
import { type Api, ApiError } from "../../../app/api.ts";
import { person } from "../../../app/testserver.ts";
import { connectionOf } from "../../../lib/connection.ts";
import { Outbox } from "../../../lib/outbox.ts";
import { type Session, SessionContext } from "../../../lib/session.ts";
import { frame, show } from "../../../parts/harness.tsx";
import { Skills } from "./Skills.tsx";
import { builtIn } from "./testing.ts";
import { filtered } from "./words.ts";

const owner = person(["owner"]);
const mine = (part: Partial<SkillLine> = {}): SkillPage => ({
  line: {
    key: "s1",
    name: "Emails to shops",
    about: "Short emails.",
    when: "Every email",
    source: "own",
    state: "in_use",
    revision: 3,
    byId: owner.person.id,
    always: [],
    agents: ["builder"],
    uses: 14,
    finished: 14,
    rightFirst: 79,
    ...part,
  },
  text: "# Always\n\n- Name the amount.",
  samples: ["A refund"],
  versions: [
    {
      number: 1,
      at: "2026-12-01T10:00:00Z",
      byId: "p2",
      name: "Emails to shops",
      when: "Every email",
      text: "# Always\n\n- Name the date.",
    },
    {
      number: 2,
      at: "2026-12-02T10:00:00Z",
      byId: owner.person.id,
      name: "Emails to shops",
      when: "Every email",
      text: "# Always\n\n- Name the amount.",
      note: "Shops asked",
    },
  ],
});

function made(own: SkillPage | undefined = mine(), online = true) {
  const server = {
    lines: builtIn(),
    own: own as SkillPage | undefined,
    team: agentDefaults.agents.map(
      ({ key, name }): TeamAgent => ({
        key,
        name,
        state: "in_use",
        revision: 0,
        setup:
          key === "builder" && own?.line.agents.includes(key)
            ? { skills: ["contract-first-api", "s1"] }
            : {},
      }),
    ),
    sent: [] as { path: string; method: string; body: unknown }[],
    no: undefined as string | undefined,
    answer: undefined as string | undefined,
  };
  const pageOf = (key: string): SkillPage => {
    if (key === "s1" && server.own) return server.own;
    const line = server.lines.find((one) => one.key === key);
    if (!line) throw new ApiError("not_found", "This does not exist.");
    return { line, text: "# Always\n- Look.", samples: ["One"], versions: [] };
  };
  const api = {
    request: async (
      path: string,
      { method = "GET", body }: { method?: string; body?: unknown } = {},
    ) => {
      if (path === "/apps")
        return [{ id: "a1", name: "Payments", archived: false }];
      if (path === "/people") return [{ id: "p2", name: "Kavya Rao" }];
      if (path === "/chats/c1/messages")
        return [
          { id: "m1", chatId: "c1", step: "answering", text: "x" },
          ...(server.answer
            ? [{ id: "m2", chatId: "c1", answersId: "m1", text: server.answer }]
            : []),
        ];
      if (method !== "GET") {
        if (server.no) throw new ApiError("wrong_step", server.no);
        server.sent.push({ path, method, body });
      }
      if (path.endsWith("/ai-team")) {
        for (const one of (body as AiTeamChange | undefined)?.agents ?? []) {
          const agent = server.team.find((a) => a.key === one.key);
          if (!agent) continue;
          agent.setup = one.setup;
          agent.revision++;
          const has = !!one.setup.skills?.includes("s1");
          if (server.own)
            server.own = {
              ...server.own,
              line: { ...server.own.line, agents: has ? [one.key] : [] },
            };
        }
        return { agents: structuredClone(server.team), toolsOff: [] };
      }
      if (path.endsWith("/words"))
        return { id: "m1", chatId: "c1", step: "waiting", text: "x" };
      const [, key = ""] = /\/skills\/([^/]+)/.exec(path) ?? [];
      if (path.endsWith("/off")) {
        const line = pageOf(key).line;
        line.state = (body as { turnedOff: boolean }).turnedOff
          ? "off"
          : "in_use";
        return pageOf(key);
      }
      if (method === "POST") {
        const { name, when = "", text = "", samples } = body as NewSkill;
        server.own = {
          ...mine({ name, when, state: "draft", revision: 1, agents: [] }),
          text,
          samples,
          versions: [],
        };
        return server.own;
      }
      if (method === "PUT" && server.own) {
        const change = body as SkillChange;
        server.own = {
          ...server.own,
          line: {
            ...server.own.line,
            revision: server.own.line.revision + 1,
            when: change.when ?? "",
            ...(change.use && { state: "in_use" }),
          },
          text: change.text ?? "",
        };
        return server.own;
      }
      if (method === "DELETE") server.own = undefined;
      if (key && method === "GET") return structuredClone(pageOf(key));
      return structuredClone([
        ...(server.own ? [server.own.line] : []),
        ...server.lines,
      ]);
    },
  } as unknown as Api;
  const session: Session = {
    api,
    connection: online
      ? { state: "online" }
      : connectionOf({ online: false, server: false, alone: false }),
    outbox: new Outbox(api, "p1", () => {}),
    listen: () => () => {},
    last: new Map(),
  };
  return {
    server,
    open: async (at = "skill=s1", me: Me = owner) => {
      const view = show(
        <SessionContext value={session}>
          <Skills />
        </SessionContext>,
        me,
      );
      frame.go(`/skills?${at}`);
      await waitFor(() => expect(frame.address).toContain(at));
      return view;
    },
  };
}
const button = (name: string | RegExp) => screen.findByRole("button", { name });
const press = async (name: string | RegExp) =>
  userEvent.click(await button(name));
const yes = async (name: string) =>
  userEvent.click(
    within(await screen.findByRole("alertdialog")).getByRole("button", {
      name,
    }),
  );
const field = (name: string | RegExp) =>
  screen.findByRole("textbox", { name }) as Promise<HTMLTextAreaElement>;
const type = async (name: string | RegExp, words: string) =>
  userEvent.type(await field(name), words);
const tab = async (name: string) =>
  userEvent.click(await screen.findByRole("tab", { name }));

afterEach(() => {
  cleanup();
  localStorage.clear();
});

it("lists skills with source, agents, uses and how often they were right", async () => {
  const { open } = made();
  await open("");
  await screen.findByText("Emails to shops");
  screen.getByText("79%");
  screen.getByText("Task briefing");
  await userEvent.type(
    screen.getByRole("searchbox", { name: "Search skills" }),
    "emails",
  );
  expect(screen.queryByText("Write a safe migration")).toBeNull();
  await userEvent.click(screen.getByRole("radio", { name: "Built in" }));
  await screen.findByText("No skills match");
});

it("puts the lowest first, and those without a number last", () => {
  const all = [
    mine({ key: "a", name: "A", rightFirst: 90 }).line,
    mine({ key: "c", name: "C", rightFirst: 40 }).line,
    ...builtIn().slice(0, 1),
  ];
  const keys = (sort: string) =>
    filtered(all, { find: "", source: "all", sort }).map((one) => one.key);
  expect(keys("lowest").slice(0, 2)).toEqual(["c", "a"]);
  expect(keys("name")).toEqual(all.map((one) => one.key));
});

it("shows a skill with its text, sample tasks, history and agents", async () => {
  await made().open();
  await screen.findByText("Name the amount.");
  screen.getByText(/^Used for: Every email\. Version 2, changed by you/);
  screen.getByText(/^Right first time in 79% of 14/);
  screen.getByText("Uses it");
  await tab("Tests");
  screen.getByText("A refund");
  await tab("History");
  screen.getByText(/^Shops asked/);
  expect(screen.queryByText("date.")).toBeNull();
  await press("Compare version 2 with the one before");
  await waitFor(() =>
    expect(document.querySelector("del, ins")).not.toBeNull(),
  );
});

it("saves a change with its reason, and goes back to a version", async () => {
  const { server, open } = made();
  await open();
  await press("Edit");
  expect((await button("Save")).hasAttribute("disabled")).toBe(true);
  await type("What it says", "\n- Name the shop.");
  await type("What changed and why", "Clearer");
  await press("Save");
  await waitFor(() =>
    expect(server.sent[0]?.body).toEqual({
      revision: 3,
      name: "Emails to shops",
      when: "Every email",
      text: "# Always\n\n- Name the amount.\n- Name the shop.",
      samples: ["A refund"],
      note: "Clearer",
    }),
  );
  await tab("History");
  await press("Restore version 1");
  await screen.findByText(/^Builder uses it with the next task/);
  await yes("Restore");
  await waitFor(() =>
    expect(server.sent[1]?.body).toMatchObject({
      revision: 4,
      restored: 1,
      text: "# Always\n\n- Name the date.",
    }),
  );
});

it("keeps a text that is not saved, and says when somebody else changed it", async () => {
  const { server, open } = made();
  const view = await open();
  await press("Edit");
  await type("What it says", " More");
  view.unmount();
  if (server.own) server.own.line.revision = 9;
  await open();
  await screen.findByText(/^Somebody else changed this skill/);
  expect((await field("What it says")).value).toMatch(/More$/);
  expect((await button("Save")).hasAttribute("disabled")).toBe(true);
  await press("Go on with my text");
  expect((await button("Save")).hasAttribute("disabled")).toBe(false);
  await press("Cancel");
  await yes("Discard changes");
  await button("Edit");
});

it("gives it to an agent and takes it away", async () => {
  const { server, open } = made();
  await open();
  await userEvent.click(
    await screen.findByRole("switch", { name: "Builder uses it" }),
  );
  await waitFor(() =>
    expect(server.sent[0]).toEqual({
      path: "/apps/a1/ai-team",
      method: "PUT",
      body: { agents: [{ key: "builder", revision: 0, setup: {} }] },
    }),
  );
  await screen.findByText("Does not use it");
  await press("Give it to an agent");
  await press("Tester");
  await waitFor(() =>
    expect(server.sent[1]?.body).toMatchObject({
      agents: [
        {
          key: "tester",
          setup: { skills: ["test-plan-from-checks", "s1"] },
        },
      ],
    }),
  );
});

it("turns a skill off, and deletes one of the team's own", async () => {
  const { server, open } = made();
  await open();
  await press("More for this skill");
  await userEvent.click(
    await screen.findByRole("menuitem", { name: /^Switch off/ }),
  );
  await screen.findByText("Off for everyone");
  expect(server.sent[0]?.body).toEqual({ turnedOff: true });
  await press("More for this skill");
  await userEvent.click(
    await screen.findByRole("menuitem", { name: "Delete" }),
  );
  await screen.findByText(/^Builder loses it with the next task/);
  expect(server.sent).toHaveLength(1);
  await yes("Delete");
  await screen.findByRole("heading", { name: "Skill library" });
  expect(server.sent[1]?.method).toBe("DELETE");
});

it("leaves a built-in skill as it is, and offers a copy", async () => {
  const { open } = made();
  await open("skill=contract-first-api");
  await screen.findByText("Needs it for its work");
  expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
  await press("More for this skill");
  expect(screen.queryByRole("menuitem", { name: /^Switch off/ })).toBeNull();
  expect(screen.queryByRole("menuitem", { name: "Delete" })).toBeNull();
  await userEvent.click(
    await screen.findByRole("menuitem", { name: "Make a copy" }),
  );
  await waitFor(async () =>
    expect((await field("Name")).value).toBe("Build to the agreement (copy)"),
  );
  expect((await field("What it says")).value).toBe("# Always\n- Look.");
});

it("makes a draft from what an agent wrote, and then lets agents use it", async () => {
  const { server, open } = made(undefined);
  server.own = undefined;
  server.answer = "# Always\n\n- Be short.";
  await open("new=1");
  await type("What should agents do differently?", "Short emails");
  await press("Write it");
  await screen.findByText("What the agent suggests");
  expect(server.sent[0]).toMatchObject({
    path: "/apps/a1/skills/words",
    body: { text: "Short emails" },
  });
  await press("Take it");
  expect((await field("What it says")).value).toBe(server.answer);
  await press("Make a draft");
  screen.getByText("Give the skill a name.");
  await type("Name", "Emails");
  await type("Sample tasks", "One\n\nTwo");
  await press("Make a draft");
  await waitFor(() =>
    expect(server.sent[1]?.body).toMatchObject({
      name: "Emails",
      samples: ["One", "Two"],
    }),
  );
  await screen.findByText("Agents can get it once it is in use.");
  // It does not say yet what it is for.
  expect((await button("Let agents use it")).hasAttribute("disabled")).toBe(
    true,
  );
  await press("Edit");
  await type("Used for", "Every email");
  await press("Save");
  await waitFor(async () =>
    expect((await button("Let agents use it")).hasAttribute("disabled")).toBe(
      false,
    ),
  );
});

it("lets agents use a draft that is complete", async () => {
  const { server, open } = made(mine({ state: "draft", agents: [] }));
  await open();
  await press("Let agents use it");
  await waitFor(() =>
    expect(server.sent[0]?.body).toMatchObject({ use: true, revision: 3 }),
  );
  await button("Give it to an agent");
});

it("changes nothing for who may only look, and says who may", async () => {
  const developer = person(["developer"]);
  const { open } = made();
  const view = await open("skill=s1", developer);
  await screen.findByText("Name the amount.");
  expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
  expect(
    screen.queryByRole("button", { name: "More for this skill" }),
  ).toBeNull();
  expect(
    screen
      .getByRole("switch", { name: "Builder uses it" })
      .hasAttribute("disabled"),
  ).toBe(true);
  view.unmount();
  await open("", developer);
  await screen.findByText(/^Can change skills: /);
  expect(screen.queryByRole("button", { name: "New skill" })).toBeNull();
});

it("saves nothing while the server is away, and keeps the text", async () => {
  await made(mine(), false).open();
  await press("Edit");
  await type("What it says", " More");
  expect((await button("Save")).hasAttribute("disabled")).toBe(true);
  screen.getByText(/Your text is kept\.$/);
});
