// @vitest-environment jsdom
import type {
  Me,
  PeopleList,
  PersonHolds,
  PersonRow,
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
import { People } from "./People.tsx";
import { dayFrom, difference, emailsIn, mayLines } from "./words.ts";

const row = (
  id: string,
  name: string,
  role: PersonRow["roles"][number],
  more: Partial<PersonRow> = {},
): PersonRow => ({
  id,
  name,
  email: `${id}@example.test`,
  roles: [role],
  status: "active",
  appIds: ["a1"],
  activeAt: "2026-01-05T09:00:00Z",
  tools: [{ tool: "codex", state: "connected" }],
  ...more,
});
const robin = row("p1", "Robin Vale", "owner");
const lin = row("lin", "Lin Moor", "lead");
const kim = row("kim", "Kim Ode", "developer");
const lee = row("lee", "lee", "design", {
  status: "invited",
  activeAt: undefined as never,
  invitedAt: "2026-01-04T09:00:00Z",
});
const nothing: PersonHolds = {
  decisions: [],
  ideas: [],
  tickets: [],
  releases: [],
  pages: 0,
  agents: 0,
  successors: ["lin", "p1"],
  standIns: ["lin"],
};

function made(state: Connection["state"] = "online") {
  const server = {
    list: { people: [robin, lin, kim, lee], sendsEmail: false } as
      | PeopleList
      | undefined,
    holds: nothing,
    others: [] as string[],
    no: undefined as ApiError | undefined,
    sent: [] as { method: string; path: string; body?: unknown }[],
  };
  const api = {
    request: async (
      path: string,
      { method = "GET", body }: { method?: string; body?: unknown } = {},
    ) => {
      if (method !== "GET") {
        server.sent.push({ method, path, body });
        if (server.no) throw server.no;
        const change = body as {
          role?: PersonRow["roles"][number];
          appIds?: string[];
        };
        const one = server.list?.people.find((p) => path === `/people/${p.id}`);
        if (one && server.list) {
          server.list = {
            ...server.list,
            people: server.list.people.map((p) =>
              p === one
                ? {
                    ...p,
                    ...(change.role && { roles: [change.role] }),
                    ...(change.appIds && { appIds: change.appIds }),
                  }
                : p,
            ),
          };
        }
        if (path.endsWith("/deactivate")) return { others: server.others };
        if (path === "/people/invites") return [{ id: "lee" }];
        return undefined;
      }
      if (path === "/apps")
        return [
          { id: "a1", name: "Shop", archived: false },
          { id: "a2", name: "Till", archived: false },
        ];
      if (path.endsWith("/holds")) return server.holds;
      if (!server.list) throw new ApiError("internal", "It broke.");
      return path === "/people" ? server.list.people : server.list;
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

const user = userEvent.setup();
const press = (name: string | RegExp) =>
  user.click(screen.getByRole("button", { name }));
const panel = (name: string) =>
  screen.getByRole("complementary", { name: `Details of ${name}` });
const role = (name: string) =>
  screen.getByRole<HTMLButtonElement>("radio", { name });

async function start(
  me: Me = person(["owner"]),
  { at = "", state = "online" as Connection["state"], change = {} } = {},
) {
  history.replaceState(null, "", `/settings/people${at}`);
  const { server, session } = made(state);
  Object.assign(server, change);
  show(
    <SessionContext value={session}>
      <People />
    </SessionContext>,
    me,
  );
  await wait();
  return server;
}

beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe("the list", () => {
  it("shows role, status and last activity", async () => {
    await start();
    const list = screen.getByRole("group", { name: "People" });
    expect(list.textContent).toContain("Robin Vale (you)");
    expect(list.textContent).toContain("Lead");
    expect(list.textContent).toMatch(/Invited\s*4 Jan/);
    expect(screen.getByText(/3 people active, 1 invited/)).toBeTruthy();
  });

  it("has no roles for somebody who works alone", async () => {
    await start(person(["owner"], { alone: true }), {
      change: { list: { people: [robin], sendsEmail: false } },
    });
    expect(screen.getByText(/Only you work here/)).toBeTruthy();
    expect(screen.queryByRole("radio")).toBeNull();
    expect(screen.queryByText("Role")).toBeNull();
    expect(screen.getByRole("button", { name: "Invite people" })).toBeTruthy();
  });

  it("says what went wrong and tries again", async () => {
    const server = await start(undefined, { change: { list: undefined } });
    expect(screen.getByText("It broke.")).toBeTruthy();
    server.list = { people: [robin], sendsEmail: false };
    await press("Try again");
    await wait();
    expect(screen.getAllByText(/Robin Vale/).length).toBeGreaterThan(0);
  });

  it("only shows, to who may only look", async () => {
    const access = table();
    access.people = { ...access.people, qa: "view" };
    await start(person(["qa"], { id: "p9", access }), { at: "?show=kim" });
    expect(screen.queryByRole("button", { name: "Invite people" })).toBeNull();
    expect(role("QA").disabled).toBe(true);
    expect(screen.queryByRole("button", { name: /Deactivate/ })).toBeNull();
  });

  it("can be read without a connection", async () => {
    await start(undefined, { at: "?show=kim", state: "offline" });
    expect(role("QA").disabled).toBe(true);
    expect(
      screen.getByRole<HTMLButtonElement>("button", { name: "Invite people" })
        .disabled,
    ).toBe(true);
  });
});

describe("a role", () => {
  it("says what is lost, gained and held before it changes", async () => {
    const server = await start(undefined, {
      at: "?show=kim",
      change: {
        holds: {
          ...nothing,
          decisions: [{ id: "d1", title: "Is this right?" }],
          tickets: [{ id: "t1", title: "Refund form" }],
        },
      },
    });
    await user.click(role("QA"));
    await wait();
    const asked = screen.getByRole("region", { name: "Change the role" });
    expect(asked.textContent).toContain("Make Kim Ode a QA?");
    expect(asked.textContent).toContain("Loses: Take over code from an agent");
    expect(asked.textContent).toContain("Decide “Stuck”");
    expect(asked.textContent).toContain(
      "1 decision waits for Kim Ode: Is this right.",
    );
    expect(asked.textContent).toContain("keeps this ticket: Refund form");
    expect(server.sent).toEqual([]);
    await press("Change role");
    await wait();
    expect(server.sent).toEqual([
      { method: "PATCH", path: "/people/kim", body: { role: "qa" } },
    ]);
    await press("Undo");
    await wait();
    expect(server.sent[1]?.body).toEqual({ role: "developer" });
  });

  it("stays for oneself, the only Owner and the only Lead", async () => {
    await start(undefined, { at: "?show=p1" });
    expect(screen.getByText("You cannot change your own role.")).toBeTruthy();
    expect(role("Lead").disabled).toBe(true);
    expect(screen.queryByRole("button", { name: /Deactivate/ })).toBeNull();
    cleanup();
    await start(undefined, { at: "?show=lin" });
    expect(screen.getByText(/Lin Moor is the only Lead/)).toBeTruthy();
    expect(role("QA").disabled).toBe(true);
    cleanup();
    await start(person(["admin"], { id: "p9" }), { at: "?show=p1" });
    expect(screen.getByText("Only an Owner changes an Owner.")).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: /Name a stand-in/ }),
    ).toBeNull();
  });

  it("offers Owner only to an Owner, and never to who is invited", async () => {
    await start(person(["admin"], { id: "p9" }), { at: "?show=kim" });
    expect(role("Owner").disabled).toBe(true);
    expect(role("QA").disabled).toBe(false);
    cleanup();
    const server = await start(undefined, { at: "?show=lee" });
    expect(screen.queryByRole("radio", { name: "Owner" })).toBeNull();
    // Nothing is lost yet, so nothing is asked.
    await user.click(role("QA"));
    await wait();
    expect(server.sent[0]?.body).toEqual({ role: "qa" });
  });

  it("says why the server refused", async () => {
    await start(undefined, {
      at: "?show=kim",
      change: { no: new ApiError("not_allowed", "That is not yours.") },
    });
    await user.click(role("QA"));
    await wait();
    await press("Change role");
    await wait();
    expect(screen.getByRole("alert").textContent).toBe("That is not yours.");
  });
});

it("keeps at least one app", async () => {
  const server = await start(undefined, { at: "?show=kim" });
  await user.click(screen.getByRole("checkbox", { name: "Shop" }));
  await wait();
  expect(server.sent).toEqual([]);
  expect(screen.getAllByText(/needs at least one app/).length).toBeGreaterThan(
    0,
  );
  await user.click(screen.getByRole("checkbox", { name: "Till" }));
  await wait();
  expect(server.sent[0]?.body).toEqual({ appIds: ["a1", "a2"] });
});

describe("somebody leaves", () => {
  it("shows what they hold and asks who takes it over", async () => {
    const server = await start(undefined, {
      at: "?show=kim",
      change: {
        others: ["Lin Moor"],
        holds: {
          ...nothing,
          successors: ["p1", "lin"],
          tickets: [{ id: "t1", title: "Refund form" }],
          pages: 2,
          agents: 1,
        },
      },
    });
    await press("Deactivate Kim Ode");
    await wait();
    const dialog = screen.getByRole("dialog", { name: "Deactivate Kim Ode?" });
    expect(dialog.textContent).toContain("1 ticket: Refund form");
    expect(dialog.textContent).toContain("2 pages in Knowledge");
    expect(dialog.textContent).toContain("1 agent stops on their computer");
    expect(server.sent).toEqual([]);
    await user.click(
      within(dialog).getByRole("button", { name: "Deactivate" }),
    );
    await wait();
    expect(server.sent).toEqual([
      {
        method: "POST",
        path: "/people/kim/deactivate",
        body: { personId: "p1" },
      },
    ]);
    expect(
      screen.getAllByText(/Robin Vale takes over.*went to Lin Moor/).length,
    ).toBeGreaterThan(0);
  });

  it("can come back", async () => {
    const gone = { ...kim, status: "deactivated" as const };
    const server = await start(undefined, {
      at: "?show=kim",
      change: { list: { people: [robin, lin, gone], sendsEmail: false } },
    });
    expect(role("QA").disabled).toBe(true);
    await press("Reactivate Kim Ode");
    await wait();
    expect(server.sent[0]?.path).toBe("/people/kim/reactivate");
  });
});

it("names a stand-in until a day, and ends it", async () => {
  const server = await start(undefined, { at: "?show=kim" });
  await press("Name a stand-in");
  await wait();
  await press("Name the stand-in");
  await wait();
  expect(server.sent).toEqual([
    {
      method: "PUT",
      path: "/people/kim/stand-in",
      body: { personId: "lin", backOn: dayFrom(new Date(), 7) },
    },
  ]);
  cleanup();
  const away = {
    ...kim,
    standIn: {
      personId: "lin",
      backOn: "2027-01-04",
      at: "2027-01-01T00:00:00Z",
    },
  };
  const next = await start(undefined, {
    at: "?show=kim",
    change: { list: { people: [robin, lin, away], sendsEmail: false } },
  });
  expect(panel("Kim Ode").textContent).toContain(
    "Kim Ode is away until Mon 4 Jan. Lin Moor can decide too.",
  );
  await press("End the time away");
  await wait();
  expect(next.sent[0]?.method).toBe("DELETE");
});

describe("an invitation", () => {
  it("goes to several people with a role and apps", async () => {
    const server = await start();
    await press("Invite people");
    await press("Send invite");
    expect(screen.getByText("Enter an email address.")).toBeTruthy();
    expect(screen.getByText("Choose a role.")).toBeTruthy();
    await user.type(
      screen.getByRole("textbox", { name: "Email" }),
      "Ann@example.test, bo@example.test",
    );
    const dialog = screen.getByRole("dialog");
    await user.click(within(dialog).getByRole("radio", { name: "QA" }));
    await user.click(within(dialog).getByRole("checkbox", { name: "Till" }));
    await press("Send 2 invites");
    await wait();
    expect(server.sent).toEqual([
      {
        method: "POST",
        path: "/people/invites",
        body: {
          invites: ["ann@example.test", "bo@example.test"].map((email) => ({
            email,
            role: "qa",
            appIds: ["a1"],
          })),
        },
      },
    ]);
    // It does not promise an email that nobody sends.
    expect(screen.getAllByText(/tell them yourself/).length).toBeGreaterThan(0);
  });

  it("is sent again or cancelled", async () => {
    const server = await start(undefined, { at: "?show=lee" });
    await press("Invite again");
    await wait();
    await press("Cancel invite");
    await user.click(
      within(screen.getByRole("alertdialog")).getByRole("button", {
        name: "Cancel invite",
      }),
    );
    await wait();
    expect(server.sent.map((one) => `${one.method} ${one.path}`)).toEqual([
      "POST /people/lee/invitation",
      "DELETE /people/lee/invitation",
    ]);
  });
});

it("finds what is wrong with addresses", () => {
  const people = [kim, lee, { ...lin, status: "deactivated" as const }];
  expect(emailsIn("a@b.co, a@b.co\nc@d.co", people)).toMatchObject({
    emails: ["a@b.co", "c@d.co"],
    error: undefined,
  });
  expect(emailsIn("a@b", people).error).toContain("“a@b” is not a full");
  expect(emailsIn("KIM@example.test", people).error).toBe(
    "Kim Ode is already here as Developer.",
  );
  expect(emailsIn("lee@example.test", people).error).toContain(
    "already invited",
  );
  expect(emailsIn("lin@example.test", people).error).toContain("Reactivate");
});

it("follows the table of permissions", () => {
  const access = table();
  access.costs = { ...access.costs, qa: "view" };
  expect(difference(access, ["developer"], "qa", []).gains).toContain(
    "See Costs in money",
  );
  expect(mayLines(access, { roles: ["qa"] }, [])[1]?.note).toContain(
    "Costs in money",
  );
  expect(mayLines(access, { roles: ["owner"] }, [])[0]?.note).toBe(
    "Everything",
  );
});

it("follows the rules an app has of its own", () => {
  const apps = [
    { id: "a1", name: "Shop" },
    {
      id: "a2",
      name: "Till",
      decisionRules: {
        accept: { roles: ["lead" as const], rule: "one is enough" as const },
      },
    },
  ];
  const access = table();
  expect(mayLines(access, { roles: ["qa"] }, apps)[3]?.note).toContain(
    "Try and accept in Shop",
  );
  expect(difference(access, ["qa"], "design", apps).loses).toContain(
    "Decide “Try and accept” in Shop",
  );
});
