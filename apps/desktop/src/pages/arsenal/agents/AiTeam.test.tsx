// @vitest-environment jsdom
import {
  type AiTeamChange,
  agentDefaults,
  type Me,
  type AiTeam as Team,
  type TeamAgent,
} from "@asmodeus/contracts";
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { afterEach, expect, it } from "vitest";
import { type Api, ApiError } from "../../../app/api.ts";
import { person, table } from "../../../app/testserver.ts";
import { connectionOf } from "../../../lib/connection.ts";
import { Outbox } from "../../../lib/outbox.ts";
import { type Session, SessionContext } from "../../../lib/session.ts";
import { frame, show } from "../../../parts/harness.tsx";
import { builtIn } from "../skills/testing.ts";
import { AiTeam } from "./AiTeam.tsx";
import { baseOf, clean, difference, history, mayText } from "./words.ts";

const owner = person(["owner"]);
const haiku = { provider: "claude", model: "haiku" };
const sonnet = { provider: "claude", model: "sonnet" };
const codex = { provider: "codex", model: "gpt-6" };

const team = (): Team => ({
  agents: agentDefaults.agents.map(({ key, name }) => ({
    key,
    name,
    state: "in_use",
    revision: 0,
    setup: {},
    instructions: `You are the ${name}. **Look** first.`,
    versions: [],
  })),
  toolsOff: [],
  models: {},
  work: [
    { size: "small", ...haiku, priceKnown: true },
    { size: "standard", ...sonnet, priceKnown: true },
    { size: "strong", provider: "claude", model: "opus", priceKnown: false },
  ],
  tools: [
    { provider: "claude", models: ["haiku", "sonnet"] },
    { provider: "codex", models: ["gpt-6"] },
  ],
  asksWhenUsedUp: false,
  price: { now: { low: 4.2, high: 5.6 }, after: { low: 4.2, high: 5.6 } },
});

function made(change: (team: Team) => void = () => {}, online = true) {
  const server = {
    team: team(),
    sent: [] as AiTeamChange[],
    asked: [] as AiTeamChange[],
    no: undefined as string | undefined,
    apps: ["Payments"],
  };
  change(server.team);
  const api = {
    request: async (
      path: string,
      { method = "GET", body }: { method?: string; body?: unknown } = {},
    ) => {
      if (path === "/apps")
        return server.apps.map((name, at) => ({
          id: `a${at + 1}`,
          name,
          archived: false,
        }));
      if (path.endsWith("/skills")) return builtIn();
      if (path === "/people") return [{ id: "p2", name: "Kavya Rao" }];
      const sent = body as AiTeamChange;
      if (path.endsWith("/price")) {
        server.asked.push(sent);
        return {
          now: { low: 4.2, high: 5.6 },
          after: { low: 7.2, high: 9.1 },
        };
      }
      if (method === "PUT") {
        if (server.no) throw new ApiError("wrong_step", server.no);
        server.sent.push(sent);
        if (sent.models) server.team.models = sent.models.after;
        server.team.agents = server.team.agents.map((agent) => {
          const one = sent.agents.find((c) => c.key === agent.key);
          return one
            ? {
                ...agent,
                setup: one.setup,
                revision: agent.revision + 1,
                state: one.turnedOff ? "off" : "in_use",
              }
            : agent;
        });
      }
      return structuredClone(server.team);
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
  const page = (
    <SessionContext value={session}>
      <AiTeam />
    </SessionContext>
  );
  return {
    server,
    open: async (me: Me = owner, at?: string) => {
      const view = show(page, me);
      await go(at || "agent=builder");
      return view;
    },
  };
}
const go = async (at: string) => {
  frame.go(`/arsenal?${at}`);
  await waitFor(() => expect(frame.address).toContain(at));
};
const button = (name: string | RegExp) => screen.findByRole("button", { name });
const press = async (name: string | RegExp) =>
  userEvent.click(await button(name));
const yes = async (name: string) =>
  userEvent.click(
    within(await screen.findByRole("alertdialog")).getByRole("button", {
      name,
    }),
  );
const bar = () => screen.queryByRole("region", { name: "Unsaved changes" });

afterEach(() => {
  cleanup();
  localStorage.clear();
});

it("lists the six agents, and what each one works on", async () => {
  await made().open();
  const list = await screen.findByRole("navigation", { name: "Agents" });
  for (const name of [
    "Shaper",
    "Designer",
    "Planner",
    "Builder",
    "Tester",
    "Reviewer",
    "Asmodeus",
  ]) {
    within(list).getByRole("button", { name });
  }
  screen.getByText(/Works on: Build and release/);
  await press("Reviewer");
  await screen.findByText(/Works on: Review of documents and of code/);
  expect(screen.queryByRole("button", { name: /^Size:/ })).toBeNull();
  await press("Asmodeus");
  await screen.findByText("Answering questions");
});

it("shows skills, tools and instructions of an agent", async () => {
  await made().open();
  await press(/^More skills/);
  await screen.findByRole("switch", { name: "Write a safe migration" });
  // Its stage always has this one, whatever is chosen.
  screen.getByText("Build to the agreement");
  expect(
    screen.queryByRole("switch", { name: "Build to the agreement" }),
  ).toBeNull();
  screen.getByRole("switch", { name: "Package manager" });
  expect(screen.queryByText("Sentry")).toBeNull();
  await userEvent.click(screen.getByRole("tab", { name: "Instructions" }));
  await screen.findByText(/You are the Builder/);
  screen.getByText("As they are built in");
  expect(screen.getByText("Look").tagName).toBe("STRONG");
});

it("collects changes with the new price, and saves them together", async () => {
  const { server, open } = made();
  await open();
  await press(/^Effort:/);
  await press("Low");
  await press(/^More skills/);
  await userEvent.click(
    await screen.findByRole("switch", { name: "Write a safe migration" }),
  );
  await press("Tester");
  await press(/^Effort:/);
  await press("High");
  expect(server.sent).toHaveLength(0);
  within(bar() as HTMLElement).getByText("2 changes not saved");
  await screen.findByText(/^A normal ticket: \$4 to \$6 → \$7 to \$10/);
  await press("Save changes");
  await waitFor(() => expect(bar()).toBeNull());
  expect(server.sent).toHaveLength(1);
  expect(server.sent[0]?.agents.map((one) => one.key).sort()).toEqual([
    "builder",
    "tester",
  ]);
  const builder = server.sent[0]?.agents.find((one) => one.key === "builder");
  expect(builder?.setup.effort).toBe("low");
  expect(builder?.setup.skills).toContain("write-migration");
  expect(builder?.revision).toBe(0);
});

it("counts nothing when a change is taken back, and can throw all away", async () => {
  const { server, open } = made();
  await open();
  await press(/^Effort:/);
  await press("Low");
  expect(bar()).not.toBeNull();
  await press(/^Effort:/);
  await press("Medium");
  expect(bar()).toBeNull();
  await press(/^Effort:/);
  await press("High");
  await press("Discard");
  expect(bar()).toBeNull();
  await button("Effort: Medium");
  expect(server.sent).toHaveLength(0);
});

it("keeps what is not saved, also when the server refuses it", async () => {
  const { server, open } = made();
  const view = await open();
  await press(/^Effort:/);
  await press("Low");
  view.unmount();
  await open();
  await button("Effort: Low");
  server.no = "Somebody else changed the AI team in the meantime.";
  await press("Save changes");
  await screen.findByText(/^Somebody else changed/);
  expect(bar()).not.toBeNull();
});

it("asks before an agent gets a tool that can do harm", async () => {
  const { server, open } = made();
  await open();
  await press("Reviewer");
  const tool = await screen.findByRole("switch", { name: "Package manager" });
  expect(tool.getAttribute("aria-checked")).toBe("false");
  await userEvent.click(tool);
  await screen.findByText(/new parts of software.*from the internet/);
  expect(bar()).toBeNull();
  await yes("Give it");
  await waitFor(() => expect(bar()).not.toBeNull());
  expect(server.sent).toHaveLength(0);
});

it("does not offer a tool that is off for the app", async () => {
  await made((t) => {
    t.toolsOff = ["Package manager"];
  }).open();
  const tool = await screen.findByRole("switch", { name: "Package manager" });
  expect(tool.getAttribute("aria-checked")).toBe("false");
  expect(tool).toHaveProperty("disabled", true);
  screen.getByText(/Off for the whole app/);
});

it("chooses one model for each size, from different tools", async () => {
  const { server, open } = made();
  await open(owner, "view=models");
  await screen.findByRole("heading", { name: "Models" });
  expect(screen.getAllByText(/Your code goes to Anthropic/)).toHaveLength(3);
  screen.getByText(/Price not known/);
  screen.getByText(/Used by Planner, Reviewer/);
  await press("Change the model for Strong");
  await press(/Codex/);
  await screen.findByText(/Your code goes to OpenAI/);
  await press("Save changes");
  await waitFor(() =>
    expect(server.sent[0]).toEqual({
      models: { before: {}, after: { strong: codex } },
      agents: [],
    }),
  );
  await press("Change the model for Strong");
  await press("Let the app choose");
  await press("Save changes");
  await waitFor(() => expect(server.sent[1]?.models?.after).toEqual({}));
});

it("says when only one tool, or none, is there", async () => {
  const view = await made((t) => {
    t.tools = t.tools?.slice(0, 1) ?? [];
  }).open(owner, "view=models");
  await screen.findByText(/^Only Claude Code is ready/);
  await press("Connect a coding tool");
  expect(frame.address).toBe("/setup");
  view.unmount();
  await made((t) => {
    t.tools = [];
    t.work = [];
  }).open(owner, "view=models");
  await screen.findByText(/^No coding tool is ready/);
  expect(screen.queryByRole("button", { name: /^Change the/ })).toBeNull();
});

it("resets an agent, and goes back to an earlier setup", async () => {
  const { server, open } = made((t) => {
    const builder = t.agents.find((one) => one.key === "builder") as TeamAgent;
    builder.revision = 2;
    builder.setup = { effort: "high" };
    builder.versions = [
      {
        number: 1,
        at: "2026-12-02T10:00:00Z",
        byId: "p2",
        setup: { effort: "low" },
      },
      {
        number: 2,
        at: "2026-12-09T10:00:00Z",
        byId: owner.person.id,
        setup: { effort: "high" },
      },
    ];
  });
  await open();
  await screen.findByText("Version 2: Effort Low → High");
  await screen.findByText("Kavya Rao, 2 Dec");
  await press("Restore version 1");
  await waitFor(() =>
    expect(server.sent[0]?.agents).toEqual([
      { key: "builder", revision: 2, setup: { effort: "low" }, restored: 1 },
    ]),
  );
  await press("Reset this agent");
  await yes("Reset");
  await button("Effort: Medium");
  expect(server.sent).toHaveLength(1);
  expect(
    (await button("Restore the built-in setup")).hasAttribute("disabled"),
  ).toBe(true);
});

it("turns off only an agent of the team's own, and keeps it", async () => {
  const { server, open } = made((t) => {
    t.agents.push({
      key: "mine",
      name: "Careful builder",
      copyOf: "builder",
      state: "in_use",
      revision: 1,
      setup: {},
    });
  });
  await open();
  await button("Effort: Medium");
  expect(screen.queryByRole("button", { name: "Turn off" })).toBeNull();
  await press("Careful builder");
  await press("Turn off");
  await yes("Turn off");
  await waitFor(() => expect(server.sent[0]?.agents[0]?.turnedOff).toBe(true));
  await button("Turn on");
  await button("Careful builder");
});

it("shows only the changed agents when asked, and all in one table", async () => {
  await made((t) => {
    const tester = t.agents.find((one) => one.key === "tester") as TeamAgent;
    tester.setup = { size: "strong" };
  }).open();
  const list = await screen.findByRole("navigation", { name: "Agents" });
  await userEvent.click(within(list).getByRole("radio", { name: "Changed" }));
  within(list).getByRole("button", { name: "Tester" });
  expect(within(list).queryByRole("button", { name: "Builder" })).toBeNull();
  await userEvent.click(
    screen.getByRole("radio", { name: "All in one table" }),
  );
  const all = await screen.findByRole("group", { name: "All agents" });
  await userEvent.click(within(all).getByRole("button", { name: "Planner" }));
  expect(frame.address).toContain("agent=planner");
});

it("lets a role change only what it may, and leaves out the rest", async () => {
  const access = table();
  Object.assign(access.tools ?? {}, { product: "view" });
  Object.assign(access.instr ?? {}, { product: "off" });
  Object.assign(access.costs ?? {}, { product: "off" });
  const product = person(["product"], { access });
  await made((t) => {
    delete t.price;
    for (const agent of t.agents) delete agent.instructions;
  }).open(product);
  await screen.findByText(/^You can change models and skills here\./);
  await button("Effort: Medium");
  expect(
    screen.getByRole("switch", { name: "Package manager" }),
  ).toHaveProperty("disabled", true);
  expect(screen.queryByRole("tab", { name: "Instructions" })).toBeNull();
  expect(screen.queryByText(/normal ticket/)).toBeNull();
});

it("changes nothing for who may only look, and says who may", async () => {
  await made().open(person(["developer"]));
  await screen.findByText(/can change models/);
  expect(screen.queryByRole("button", { name: /^Effort:/ })).toBeNull();
  for (const one of screen.getAllByRole("switch")) {
    expect(one).toHaveProperty("disabled", true);
  }
  expect(screen.queryByRole("button", { name: /^Restore/ })).toBeNull();
});

it("keeps changes while the server is away", async () => {
  const { server, open } = made(() => {}, false);
  await open();
  await press(/^Effort:/);
  await press("Low");
  expect((await button("Save changes")).hasAttribute("disabled")).toBe(true);
  within(bar() as HTMLElement).getByText(/Your changes are kept/);
  expect(server.asked).toHaveLength(0);
});

it("asks which app it is about, and says when there is none", async () => {
  const several = made();
  several.server.apps = ["One", "Two"];
  const view = await several.open();
  await screen.findByText("Which app is it about?");
  view.unmount();
  const none = made();
  none.server.apps = [];
  await none.open();
  await screen.findByText(/^Every agent uses the setup that is built in/);
});

it("puts a setup and its history into words", () => {
  const builder = baseOf({ key: "builder" });
  expect(
    clean(builder, { effort: "medium", tools: ["Package manager"] }),
  ).toEqual({});
  expect(difference(builder, {}, { size: "strong", tools: [] })).toBe(
    "Model As large as the ticket → Strong. Removed Package manager",
  );
  const rows = history(builder, [
    { number: 1, at: "", byId: "p", setup: {}, instructions: "New words" },
    { number: 2, at: "", byId: "p", setup: {}, restored: 0 },
  ]);
  expect(rows.map((row) => row.text)).toEqual([
    "Went back to the built-in setup",
    "Instructions changed",
    "As it is built in",
  ]);
  expect(mayText(owner)).toBeUndefined();
  expect(mayText(person(["developer"], { alone: true }))).toBeUndefined();
});
