// @vitest-environment jsdom
import {
  type AiTeamChange,
  agentDefaults,
  type Me,
  type Message,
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
import { AiTeam } from "../agents/AiTeam.tsx";
import { builtIn } from "../skills/testing.ts";

const owner = person(["owner"]);
const usual = "You build one task.\n\n- Look first.\n- Never guess.";

const team = (): Team => ({
  agents: agentDefaults.agents.map(({ key, name }) => ({
    key,
    name,
    state: "in_use",
    revision: 0,
    setup: {},
    instructions: usual,
    versions: [],
  })),
  toolsOff: [],
  models: {},
  work: [],
  tools: [],
  asksWhenUsedUp: false,
});
const own = (part: Partial<TeamAgent> = {}): TeamAgent => ({
  key: "own-data-builder",
  name: "Data builder",
  copyOf: "builder",
  state: "draft",
  revision: 1,
  setup: {},
  instructions: usual,
  when: "Migrations",
  byId: owner.person.id,
  versions: [],
  ...part,
});

function made(change: (team: Team) => void = () => {}, online = true) {
  const server = {
    team: team(),
    sent: [] as { path: string; method: string; body: unknown }[],
    no: undefined as string | undefined,
    answer: undefined as string | undefined,
    step: "answering" as Message["step"],
  };
  change(server.team);
  const api = {
    request: async (
      path: string,
      { method = "GET", body }: { method?: string; body?: unknown } = {},
    ) => {
      if (path === "/apps")
        return [{ id: "a1", name: "Payments", archived: false }];
      if (path.endsWith("/skills")) return builtIn();
      if (path === "/people") return [{ id: "p2", name: "Kavya Rao" }];
      if (path === "/chats/c1/messages")
        return [
          { id: "m1", chatId: "c1", step: server.step, text: "x" },
          ...(server.answer
            ? [{ id: "m2", chatId: "c1", answersId: "m1", text: server.answer }]
            : []),
        ];
      if (method !== "GET") {
        if (server.no) throw new ApiError("wrong_step", server.no);
        server.sent.push({ path, method, body });
      }
      if (path.endsWith("/words"))
        return { id: "m1", chatId: "c1", step: "waiting", text: "x" };
      if (path.endsWith("/agents") && method === "POST") {
        const { name, when, copyOf } = body as TeamAgent;
        const one = own({
          name,
          copyOf: copyOf ?? "builder",
          when: when ?? "",
        });
        server.team.agents.push(one);
        return one;
      }
      if (path.endsWith("/add")) {
        for (const one of server.team.agents) {
          if (one.copyOf) one.askedAt = "2026-12-20T10:00:00Z";
        }
      }
      if (method === "DELETE")
        server.team.agents = server.team.agents.filter((one) => !one.copyOf);
      if (method === "PUT") {
        for (const one of (body as AiTeamChange).agents) {
          const agent = server.team.agents.find((a) => a.key === one.key);
          if (!agent) continue;
          agent.revision++;
          agent.setup = one.setup;
          if (one.instructions !== undefined) {
            delete agent.usualInstructions;
            if (one.instructions) agent.usualInstructions = usual;
            agent.instructions = one.instructions || usual;
          }
        }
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
  return {
    server,
    open: async (me: Me = owner, at = "agent=builder&tab=instructions") => {
      const view = show(
        <SessionContext value={session}>
          <AiTeam />
        </SessionContext>,
        me,
      );
      frame.go(`/arsenal?${at}`);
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

afterEach(() => {
  cleanup();
  localStorage.clear();
});

it("saves what was written by section, with the difference and the reason", async () => {
  const { server, open } = made();
  await open();
  await press("Edit instructions");
  expect((await button("Review and save")).hasAttribute("disabled")).toBe(true);
  await type("Rules: never", "- Touch a migration.");
  await press("Review and save");
  expect(server.sent).toHaveLength(0);
  screen.getByText("What changes");
  screen.getByText("Touch a migration.");
  expect((await button("Save")).hasAttribute("disabled")).toBe(true);
  await type("What changed and why", "Too risky");
  await press("Save");
  await waitFor(() => expect(server.sent).toHaveLength(1));
  expect(server.sent[0]?.body).toEqual({
    agents: [
      {
        key: "builder",
        revision: 0,
        setup: {},
        instructions: `## Role\n\n${usual}\n\n## Rules: never\n\n- Touch a migration.`,
        note: "Too risky",
      },
    ],
  });
  await button("Edit instructions");
  await press("Compare with the built-in ones");
  screen.getByText("Touch a migration.");
  await press("Go back to them");
  await yes("Go back");
  await waitFor(() =>
    expect(server.sent[1]?.body).toMatchObject({
      agents: [{ instructions: "" }],
    }),
  );
});

it("edits the same text as Markdown", async () => {
  await made().open();
  await press("Edit instructions");
  await type("Done when", "It works.");
  await userEvent.click(screen.getByRole("switch", { name: "Markdown" }));
  const all = await field("Instructions as Markdown");
  expect(all.value).toContain("## Done when\n\nIt works.");
  await userEvent.type(all, " Always.");
  await userEvent.click(screen.getByRole("switch", { name: "Markdown" }));
  expect((await field("Done when")).value).toBe("It works. Always.");
});

it("keeps a text that is not saved, and asks before it is thrown away", async () => {
  const { server, open } = made();
  const view = await open();
  await press("Edit instructions");
  await type("Role", " More.");
  view.unmount();
  server.team.agents = server.team.agents.map((one) => ({
    ...one,
    instructions: "Somebody else was here.",
  }));
  await open();
  await screen.findByText(/^Your text from the last time/);
  await screen.findByText(/^Somebody else saved these instructions/);
  expect((await field("Role")).value).toMatch(/More\.$/);
  await press("Cancel");
  await yes("Throw away");
  await button("Edit instructions");
  await screen.findByText("Somebody else was here.");
});

it("lets an agent suggest a change, which is saved by nobody but the person", async () => {
  const { server, open } = made();
  server.answer = `${usual}\n- Never touch a migration.`;
  await open();
  await press("Edit instructions");
  await type("Let an agent change it", "Leave migrations alone");
  await press("Suggest a change");
  await screen.findByText("What the agent suggests");
  screen.getByText("Never touch a migration.");
  expect(server.sent.map((one) => one.path)).toEqual([
    "/apps/a1/ai-team/words",
  ]);
  expect(server.sent[0]?.body).toEqual({
    key: "builder",
    instructions: usual,
    text: "Leave migrations alone",
    tries: false,
  });
  await press("Take it");
  expect((await field("Role")).value).toContain("Never touch a migration.");
  expect(server.sent).toHaveLength(1);
});

it("tries the text as it is now without running anything", async () => {
  const { server, open } = made();
  server.answer = "I would look at the endpoint first.";
  await open();
  await press("Edit instructions");
  await type("Role", "\n- Ask first.");
  await press("Try it");
  await type("Try it with a request", "Add a refund");
  await press("Say what it would do");
  await screen.findByText("I would look at the endpoint first.");
  screen.getByText(/Nothing ran, and nothing changed/);
  expect(server.sent[0]?.body).toMatchObject({
    tries: true,
    instructions: `${usual}\n- Ask first.`,
  });
});

it("says why there is no answer", async () => {
  const { server, open } = made();
  server.step = "failed";
  await open();
  await press("Edit instructions");
  await type("Let an agent change it", "Something");
  await press("Suggest a change");
  await screen.findByText("The agent stopped before it answered.");
});

it("makes a draft from one of the six, and throws it away", async () => {
  const { server, open } = made();
  await open();
  await press("New agent");
  await press("Make a draft");
  screen.getByText("Give the agent a name.");
  screen.getByText("Say when Asmodeus should use it.");
  await userEvent.click(screen.getByRole("radio", { name: /^Tester/ }));
  await type("Name", "Night tester");
  await type("When to use it", "Slow checks");
  await press("Make a draft");
  await waitFor(() =>
    expect(server.sent[0]?.body).toEqual({
      copyOf: "tester",
      name: "Night tester",
      when: "Slow checks",
    }),
  );
  await waitFor(() => expect(frame.address).toContain("own-data-builder"));
  await screen.findByRole("heading", { name: /^Night tester/ });
  await press("Throw away");
  await yes("Throw away");
  await waitFor(() => expect(server.sent[1]?.method).toBe("DELETE"));
});

it("adds a draft with the right, after saying what that means", async () => {
  const { server, open } = made((t) => t.agents.push(own()));
  await open(owner, "agent=own-data-builder");
  await press("Add to Arsenal");
  await screen.findByText(/in the place of the Builder.*Migrations/);
  expect(server.sent).toHaveLength(0);
  await yes("Add it");
  await waitFor(() =>
    expect(server.sent[0]).toMatchObject({
      path: "/apps/a1/agents/own-data-builder/add",
      body: { revision: 1 },
    }),
  );
});

it("lets somebody without the right work on their draft and ask for it", async () => {
  const developer = person(["developer"]);
  const { server, open } = made((t) =>
    t.agents.push(own({ byId: developer.person.id })),
  );
  await open(developer, "agent=own-data-builder");
  await screen.findByText("Only you see this draft");
  await button("Effort: Medium");
  await press("Ask to add it");
  await screen.findByText(/^Waits until it is added: /);
  expect(server.sent).toHaveLength(1);
  expect(screen.queryByRole("button", { name: "Ask to add it" })).toBeNull();
  await userEvent.click(screen.getByRole("tab", { name: "Instructions" }));
  await button("Edit instructions");
  await press("Builder");
  await userEvent.click(screen.getByRole("tab", { name: "Instructions" }));
  await screen.findByText("As they are built in");
  expect(
    screen.queryByRole("button", { name: "Edit instructions" }),
  ).toBeNull();
});

it("shows a draft that somebody asks for, to read and to add", async () => {
  const { open } = made((t) =>
    t.agents.push(own({ byId: "p2", askedAt: "2026-12-20T10:00:00Z" })),
  );
  await open(owner, "agent=own-data-builder&tab=instructions");
  await screen.findByText(/^Kavya Rao made this agent and asks/);
  await screen.findByText("Asks to be added");
  await button("Add to Arsenal");
  expect(
    screen.queryByRole("button", { name: "Edit instructions" }),
  ).toBeNull();
  expect(screen.queryByRole("button", { name: "Throw away" })).toBeNull();
});

it("offers no new agent to whoever may not read instructions", async () => {
  const access = table();
  Object.assign(access.instr ?? {}, { product: "off" });
  await made((t) => {
    for (const one of t.agents) delete one.instructions;
  }).open(person(["product"], { access }), "agent=builder");
  await button("Effort: Medium");
  expect(screen.queryByRole("button", { name: "New agent" })).toBeNull();
});

it("saves nothing while the server is away, and keeps the text", async () => {
  await made(() => {}, false).open();
  await press("Edit instructions");
  await type("Hands over", "Short.");
  await press("Review and save");
  await type("What changed and why", "Shorter");
  expect((await button("Save")).hasAttribute("disabled")).toBe(true);
  screen.getByText(/Your text is kept\.$/);
});
