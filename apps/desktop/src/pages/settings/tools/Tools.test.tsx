// @vitest-environment jsdom
import type { Me, ToolRules, ToolRulesChange } from "@asmodeus/contracts";
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { afterEach, expect, it } from "vitest";
import { type Api, ApiError } from "../../../app/api.ts";
import { person } from "../../../app/testserver.ts";
import { connectionOf } from "../../../lib/connection.ts";
import { Outbox } from "../../../lib/outbox.ts";
import { type Session, SessionContext } from "../../../lib/session.ts";
import { frame, show } from "../../../parts/harness.tsx";
import { Tools } from "./Tools.tsx";
import { clash, closesAll } from "./words.ts";

const owner = person(["owner"]);
const usual: ToolRules = {
  internet: "registry",
  protectedFiles: [".env*", "*.pem", "secrets/**", "legal/**"],
  commands: {
    run: ["npm test"],
    ask: ["prisma migrate deploy"],
    never: ["rm -rf /"],
  },
};

function made(online = true, names = ["Payments"]) {
  const server = {
    rules: structuredClone(usual),
    sent: [] as ToolRulesChange[],
    no: undefined as string | undefined,
    broken: false,
  };
  const api = {
    request: async (
      path: string,
      { method = "GET", body }: { method?: string; body?: unknown } = {},
    ) => {
      if (path === "/apps")
        return names.map((name, at) => ({
          id: `a${at + 1}`,
          name,
          archived: false,
        }));
      if (server.broken) throw new ApiError("internal", "It broke.");
      if (method === "PUT") {
        if (server.no) throw new ApiError("wrong_step", server.no);
        server.sent.push(body as ToolRulesChange);
        server.rules = (body as ToolRulesChange).after;
      }
      return server.rules;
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
    open: (me: Me = owner) =>
      show(
        <SessionContext value={session}>
          <Tools />
        </SessionContext>,
        me,
      ),
  };
}
const list = (name: string) => screen.findByRole("region", { name });
const yes = async (name: string) =>
  userEvent.click(
    within(await screen.findByRole("alertdialog")).getByRole("button", {
      name,
    }),
  );

afterEach(() => {
  cleanup();
  localStorage.clear();
});

it("shows what is always on as locked", async () => {
  made().open();
  const files = await list("Protected files");
  expect(within(files).getAllByText("Always")).toHaveLength(3);
  expect(
    within(files).getAllByRole("button", { name: /^Remove/ }),
  ).toHaveLength(1);
  // Four rules, and the briefing and Git.
  expect(screen.getAllByText("Always on")).toHaveLength(6);
  expect(screen.getAllByRole("switch")).toHaveLength(1);
  screen.getByText(/^Safe: .* except to install parts of software/);
});

it("asks before any website, and offers to undo it", async () => {
  const { server, open } = made();
  open();
  await userEvent.click(
    await screen.findByRole("radio", { name: /^Any website/ }),
  );
  expect(server.sent).toHaveLength(0);
  await yes("Let them ask");
  await screen.findByText(/^Careful: /);
  expect(server.sent[0]?.before.internet).toBe("registry");
  await userEvent.click(await screen.findByRole("button", { name: "Undo" }));
  await waitFor(() => expect(server.rules.internet).toBe("registry"));
});

it("takes the internet away at once", async () => {
  const { server, open } = made();
  open();
  await userEvent.click(await screen.findByRole("radio", { name: /^Nothing/ }));
  await waitFor(() => expect(server.rules.internet).toBe("none"));
});

it("adds protected files, and asks before one is opened", async () => {
  const { server, open } = made();
  open();
  const files = await list("Protected files");
  const field = within(files).getByRole("textbox");
  await userEvent.type(field, "**{Enter}");
  within(files).getByText("This would close every file.");
  await userEvent.clear(field);
  await userEvent.type(field, "keys/**{Enter}");
  await waitFor(() => expect(server.rules.protectedFiles).toContain("keys/**"));
  await userEvent.click(
    within(files).getByRole("button", { name: "Remove legal/**" }),
  );
  await yes("Stop protecting it");
  await waitFor(() =>
    expect(server.rules.protectedFiles).not.toContain("legal/**"),
  );
});

it("moves commands, and says what taking one off can do", async () => {
  const { server, open } = made();
  open();
  const run = await list("Run without asking");
  await userEvent.type(within(run).getByRole("textbox"), "rm -rf /{Enter}");
  within(run).getByText(/is on Never, so this stays refused/);
  await userEvent.click(
    within(run).getByRole("button", { name: "Remove npm test" }),
  );
  await waitFor(() => expect(server.rules.commands.run).toEqual([]));
  const never = await list("Never");
  await userEvent.click(
    within(never).getByRole("button", { name: "Remove rm -rf /" }),
  );
  screen.getByText(/could delete every file it can reach/);
  await yes("Take it off");
  await waitFor(() => expect(server.rules.commands.never).toEqual([]));
});

it("turns a tool off, and shows who uses it", async () => {
  const { server, open } = made();
  open();
  await screen.findByText(
    /Used by Builder and Tester, unless Arsenal says otherwise\.$/,
  );
  await userEvent.click(
    screen.getByRole("switch", { name: "Package manager" }),
  );
  await yes("Turn off Package manager");
  await waitFor(() =>
    expect(server.rules.toolsOff).toEqual(["Package manager"]),
  );
  await userEvent.click(
    screen.getByRole("switch", { name: "Package manager" }),
  );
  await waitFor(() => expect(server.rules.toolsOff).toEqual([]));
});

it("says when somebody else was faster", async () => {
  const { server, open } = made();
  server.no = "Somebody else changed these rules in the meantime.";
  open();
  await userEvent.click(await screen.findByRole("radio", { name: /^Nothing/ }));
  await screen.findByText(server.no);
});

it("can only be read without the right, and offline", async () => {
  const { open } = made();
  open(person(["lead"]));
  await list("Never");
  expect(screen.queryByRole("textbox")).toBeNull();
  expect(screen.queryByRole("button", { name: /^Remove/ })).toBeNull();
  expect(screen.getByRole<HTMLButtonElement>("switch").disabled).toBe(true);
  screen.getByText(/The Owner or an Admin/);
  cleanup();
  made(false).open();
  await list("Never");
  expect(screen.getAllByRole<HTMLInputElement>("textbox")[0]?.disabled).toBe(
    true,
  );
});

it("asks which app when there are more, and leads to the changes", async () => {
  made(true, ["Payments", "Portal"]).open();
  await screen.findByText("Which app is it about?");
  await userEvent.click(
    screen.getAllByRole("button", { name: "App: choose" })[0] as HTMLElement,
  );
  await userEvent.click(await screen.findByRole("button", { name: "Portal" }));
  await screen.findByRole("button", { name: "App: Portal" });
  await userEvent.click(
    await screen.findByRole("button", { name: "Changes to these rules" }),
  );
  expect(frame.address).toBe("/settings/activity?kind=settings&app=a2");
});

it("shows an error with a way to try again", async () => {
  const { server, open } = made();
  server.broken = true;
  open();
  await screen.findByText("It broke.");
  server.broken = false;
  await userEvent.click(screen.getByRole("button", { name: "Try again" }));
  await list("Never");
});

it("knows when two lists say different things", () => {
  const { commands } = usual;
  expect(clash(commands, "ask", "NPM  test --watch")).toMatch(
    /on “Run without asking” already/,
  );
  expect(clash(commands, "run", "prisma migrate deploy")).toMatch(
    /on “Ask a person first” already/,
  );
  expect(clash(commands, "never", "npm test")).toBeUndefined();
  expect(clash(commands, "never", "rm -rf /")).toMatch(/this list already/);
  expect(clash(commands, "run", "npm testing")).toBeUndefined();
  expect(["*", "**/*", "/", "./**"].every(closesAll)).toBe(true);
  expect(closesAll(".env*")).toBe(false);
});
