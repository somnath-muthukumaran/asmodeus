// @vitest-environment jsdom
import type {
  Agreement,
  App,
  AppDetails,
  Connection as Found,
  FoundCall,
  Repository,
} from "@asmodeus/contracts";
import { cleanup, screen, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type Api, ApiError } from "../../../app/api.ts";
import { person } from "../../../app/testserver.ts";
import { type Connection, connectionOf } from "../../../lib/connection.ts";
import { Outbox } from "../../../lib/outbox.ts";
import { type Session, SessionContext } from "../../../lib/session.ts";
import { frame, show, wait } from "../../../parts/harness.tsx";
import { Apps } from "./Apps.tsx";
import { codeOf, mapChanges, runOf } from "./words.ts";

const owner = person(["owner"]);
const developer = person(["developer"]);
const alone = person(["owner"], { alone: true });
const at = "2026-01-01T00:00:00Z";
const stored = { revision: 3, createdAt: at, updatedAt: at };

const repository = (id: string, languages: string[]): Repository => ({
  ...stored,
  id,
  name: `${id}-service`,
  place: `/work/${id}`,
  appId: "a1",
  mainBranch: "main",
  languages,
  commands: {},
  protectedFiles: [],
});

const call = (caller: string, names: string[] = []): FoundCall => ({
  caller,
  called: "bill",
  kind: "openapi",
  file: "openapi.yaml",
  names,
});

const agreement = (id: string, from: string): Agreement => ({
  ...stored,
  id,
  fromRepositoryId: from,
  toRepositoryId: "bill",
  kind: "openapi",
  file: "openapi.yaml",
  version: 1,
  tests: [],
});

const app = (id: string, name: string, key: string, part = {}): App => ({
  ...stored,
  id,
  name,
  key,
  strategy: "production",
  peopleIds: ["p1"],
  archived: false,
  ...part,
});

const details = (): AppDetails[] => [
  {
    app: app("a1", "Payments", "PAY", {
      runRecipe: {
        parts: [
          {
            repositoryId: "bill",
            kind: "opens",
            start: "go run .",
            settings: ["BILL_KEY"],
          },
          { repositoryId: "web", kind: "opens", start: "npm run dev" },
        ],
      },
    }),
    repositories: [repository("bill", ["Go"]), repository("web", ["React"])],
    agreements: [agreement("g1", "web")],
    lastActiveAt: at,
  },
  {
    app: app("a2", "Old shop", "SHOP", { archived: true }),
    repositories: [],
    agreements: [],
    lastActiveAt: at,
  },
];

function made(state: Connection["state"] = "online") {
  const server = {
    list: details() as AppDetails[] | undefined,
    found: { state: "found", calls: [] } as Partial<Found>,
    sent: [] as { method: string; path: string; body?: unknown }[],
    no: undefined as ApiError | undefined,
  };
  const api = {
    request: async (
      path: string,
      { method = "GET", body }: { method?: string; body?: unknown } = {},
    ) => {
      if (method !== "GET") {
        server.sent.push({ method, path, ...(body !== undefined && { body }) });
        if (server.no) throw server.no;
      }
      if (path.startsWith("/connections"))
        return { id: "c1", from: "x", repositories: [], ...server.found };
      if (path === "/people")
        return [
          { id: "p1", name: "Ann Lee", roles: ["owner"], status: "active" },
        ];
      if (path === "/apps") return server.list?.map((one) => one.app) ?? [];
      if (path === "/strategies") throw new ApiError("internal", "Not here.");
      if (!server.list) throw new ApiError("internal", "It broke.");
      if (path === "/apps/details") return structuredClone(server.list);
      const [, , id, what] = path.split("/");
      const one = server.list.find((one) => one.app.id === id) as AppDetails;
      if (what === "archived")
        one.app.archived = (body as { archived: boolean }).archived;
      return structuredClone(one);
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
const open = async (address = "", me = owner) => {
  history.replaceState(null, "", `/settings/apps${address}`);
  show(
    <SessionContext value={world.session}>
      <Apps />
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
const button = (name: string) =>
  screen.getByRole("button", { name }) as HTMLButtonElement;
const field = (name: string) =>
  screen.getByRole("textbox", { name }) as HTMLInputElement;
const write = async (name: string, text: string) => {
  await user.clear(field(name));
  if (text) await user.type(field(name), text);
};
const last = () => world.server.sent.at(-1);
const text = () => document.body.textContent;

beforeEach(() => {
  localStorage.clear();
  world = made();
});
afterEach(cleanup);

describe("the list", () => {
  it("shows code, strategy, people and last activity", async () => {
    await open();
    const row = screen
      .getByText("/work/bill and 1 more")
      .closest("li") as HTMLElement;
    expect(row.textContent).toContain("/work/bill and 1 more");
    expect(row.textContent).toContain("Production");
    expect(row.textContent).toContain("1 Jan");
    expect(screen.getByText("Old shop").closest("li")?.textContent).toContain(
      "Archived",
    );
    await press("Open Payments");
    expect(frame.address).toContain("open=a1");
  });

  it("hides people from who works alone", async () => {
    await open("", alone);
    expect(screen.queryByText("People")).toBeNull();
    expect(text()).toContain("Each app has its own repositories, docs and");
  });

  it("offers a request to who may not create one", async () => {
    await open("", developer);
    await press("Ask for an app");
    expect(frame.address).toBe("/new-app");
  });

  it("says that it broke, and that an app is not there", async () => {
    await open("?open=a9");
    expect(text()).toContain("This app does not exist.");
    cleanup();
    world = made();
    world.server.list = undefined;
    await open();
    expect(text()).toContain("It broke.");
  });
});

describe("one app", () => {
  it("shows how each repository runs and who calls whom", async () => {
    await open("?open=a1");
    expect(text()).toContain("Go · Starts with: go run .");
    expect(text()).toContain("web-service calls bill-service");
    expect(text()).toContain("Only in Asmodeus");
    expect(text()).toContain("Ann Lee");
  });

  it("leads to its decisions and tools, with this app open", async () => {
    await open("?open=a1");
    await press("Open Decisions and limits");
    expect(frame.address).toBe("/settings/limits");
    const prefs = JSON.parse(localStorage.getItem("asmodeus.prefs.p1") ?? "{}");
    expect(prefs.app).toBe("a1");
  });

  it("asks before it is archived, and can be restored", async () => {
    await open("?open=a1");
    await press("Archive");
    const question = screen.getByRole("alertdialog");
    expect(question.textContent).toContain("Agents stop at a safe point");
    await user.click(
      within(question).getByRole("button", { name: "Archive Payments" }),
    );
    await wait();
    expect(last()).toEqual({
      method: "PUT",
      path: "/apps/a1/archived",
      body: { archived: true },
    });
    expect(text()).toContain("This app is archived.");
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Add a repository" }),
    ).toBeNull();
    await press("Restore");
    expect(last()?.body).toEqual({ archived: false });
    button("Edit");
  });

  it("refuses a key that is taken while it is typed", async () => {
    await open("?open=a1");
    await press("Edit");
    await write("Key", "shop");
    expect(text()).toContain("SHOP is already used by another app.");
    expect(button("Save").disabled).toBe(true);
    await write("Key", "PA");
    expect(text()).toContain("The ones that are there keep their number.");
    await user.click(screen.getByRole("radio", { name: /bill-service/ }));
    await press("Save");
    expect(last()).toEqual({
      method: "PUT",
      path: "/apps/a1",
      body: {
        revision: 3,
        name: "Payments",
        key: "PA",
        docsRepositoryId: "bill",
      },
    });
  });

  it("shows what another strategy changes before the app follows it", async () => {
    await open("?open=a1");
    await press("Change strategy");
    expect(button("See what changes").disabled).toBe(true);
    await user.click(screen.getByRole("radio", { name: /^Prototype/ }));
    await press("See what changes");
    expect(text()).toContain("Move Payments from Production to Prototype?");
    await press("Move Payments");
    expect(last()).toEqual({
      method: "PUT",
      path: "/apps/a1/strategy",
      body: { strategy: "prototype" },
    });
  });

  it("corrects the languages and how a repository runs", async () => {
    await open("?open=a1");
    await press("Change bill-service");
    await press("Languages and how it runs", "menuitem");
    await write("Languages", "Go, SQL");
    await write("How to start", "make run");
    await press("Save");
    expect(last()).toEqual({
      method: "PUT",
      path: "/apps/a1/repositories/bill",
      body: {
        revision: 3,
        languages: ["Go", "SQL"],
        run: { kind: "opens", start: "make run", settings: ["BILL_KEY"] },
      },
    });
  });

  it("uses a test environment only after a yes to its address", async () => {
    await open("?open=a1");
    await press("Change bill-service");
    await press("Name a test environment", "menuitem");
    await write("Address", "https://bill.test.example.com");
    expect(button("Use it").disabled).toBe(true);
    await press(/^Yes, results may send data/, "checkbox");
    // Another address needs another yes.
    await user.type(field("Address"), "/v1");
    expect(button("Use it").disabled).toBe(true);
    await press(/^Yes, results may send data/, "checkbox");
    world.server.no = new ApiError("invalid", "That is not an address.");
    await press("Use it");
    expect(text()).toContain("That is not an address.");
    world.server.no = undefined;
    await press("Use it");
    expect(last()).toEqual({
      method: "PUT",
      path: "/apps/a1/repositories/bill/test-environment",
      body: { address: "https://bill.test.example.com/v1" },
    });
  });

  it("takes a repository out after a question", async () => {
    await open("?open=a1");
    await press("Change web-service");
    await press("Take web-service out of the app", "menuitem");
    expect(world.server.sent).toEqual([]);
    await press("Take it out");
    expect(last()).toEqual({
      method: "DELETE",
      path: "/apps/a1/repositories/web",
    });
  });

  it("changes the map only as far as the person says yes", async () => {
    world.server.found = {
      state: "found",
      calls: [call("jobs", ["a"]), call("web", ["b"])],
    };
    await open("?open=a1");
    await press("Look for changes");
    expect(world.server.sent).toEqual([
      {
        method: "POST",
        path: "/connections",
        body: { from: "Payments", appId: "a1" },
      },
    ]);
    expect(text()).toContain("The code says something else now");
    await press("web-service calls bill-service", "checkbox");
    await press("Change the map");
    expect(
      world.server.sent.find((one) => one.path === "/apps/a1/calls"),
    ).toMatchObject({
      method: "PUT",
      body: {
        connectionId: "c1",
        add: [call("jobs", ["a"])],
        removeIds: [],
      },
    });
  });

  it("says when the code and the map agree", async () => {
    world.server.found = { state: "found", calls: [call("web")] };
    await open("?open=a1");
    await press("Look for changes");
    expect(text()).toContain("The code says the same as the map.");
  });

  it("lets others only look, and nobody change it offline", async () => {
    await open("?open=a1", developer);
    expect(text()).toContain("can change this.");
    expect(screen.queryByRole("button", { name: "Archive" })).toBeNull();
    cleanup();
    world = made("offline");
    world.session.last.set("/apps/details", details());
    await open("?open=a1");
    expect(button("Archive").disabled).toBe(true);
  });
});

describe("the words", () => {
  it("finds what is new, different and gone in the map", () => {
    const [one] = details() as [AppDetails];
    one.agreements.push(agreement("g2", "bill"));
    expect(
      mapChanges(one, [call("web", ["b"]), call("jobs")]).map((change) => [
        change.what,
        change.agreementId,
      ]),
    ).toEqual([
      ["changed", undefined],
      ["new", undefined],
      ["gone", "g2"],
    ]);
  });

  it("knows an app without code, and a repository without a recipe", () => {
    const [one, old] = details() as [AppDetails, AppDetails];
    expect(codeOf(old)).toBe("No code yet");
    expect(runOf(one.repositories[0] as Repository)).toEqual({
      kind: "tests_only",
      settings: [],
    });
  });
});
