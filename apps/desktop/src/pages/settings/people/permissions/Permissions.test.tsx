// @vitest-environment jsdom
import {
  type AccessChange,
  type AppShort,
  accessDefaults,
  type Me,
} from "@asmodeus/contracts";
import { cleanup, screen, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import { type Api, ApiError } from "../../../../app/api.ts";
import { person, table } from "../../../../app/testserver.ts";
import { type Connection, connectionOf } from "../../../../lib/connection.ts";
import { Outbox } from "../../../../lib/outbox.ts";
import { type Session, SessionContext } from "../../../../lib/session.ts";
import { show, wait } from "../../../../parts/harness.tsx";
import { Permissions } from "./Permissions.tsx";
import { back, resets, ruleResets, said } from "./words.ts";

const shop: AppShort = {
  id: "a1",
  name: "Shop",
  key: "SHO",
  strategy: "mvp",
  archived: false,
  revision: 4,
  repositories: [],
};
const user = userEvent.setup();

async function start(
  me: Me = person(["owner"]),
  { apps = [shop], state = "online" as Connection["state"] } = {},
) {
  const server = {
    no: undefined as ApiError | undefined,
    sent: [] as { path: string; body: unknown }[],
  };
  let revision = 4;
  const api = {
    request: async (
      path: string,
      { method = "GET", body }: { method?: string; body?: unknown } = {},
    ) => {
      if (method === "GET") return path === "/apps" ? apps : [];
      server.sent.push({ path, body });
      if (server.no) throw server.no;
      if (path === "/access") {
        const now = structuredClone(me.access);
        for (const one of (body as { changes: AccessChange[] }).changes) {
          now[one.feature] = { ...now[one.feature], [one.role]: one.level };
        }
        return now;
      }
      revision += 1;
      return { id: "a1", revision };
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
  show(
    <SessionContext value={session}>
      <Permissions />
    </SessionContext>,
    me,
  );
  await wait();
  return server;
}

const box = (name: string | RegExp, role = "button") =>
  screen.getByRole<HTMLButtonElement>(role, { name });
const press = async (name: string | RegExp, role = "button") => {
  await user.click(box(name, role));
  await wait();
};

afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe("the table", () => {
  it("has a box for every feature and role but the Owner", async () => {
    await start(undefined, { apps: [] });
    const boxes = document.querySelectorAll("[data-box]");
    expect(boxes).toHaveLength(114);
    expect(boxes).toHaveLength(accessDefaults.features.length * 6);
    expect(screen.queryByRole("columnheader", { name: "Owner" })).toBeNull();
  });

  it("changes a box at once, and can be undone", async () => {
    const server = await start();
    await press("QA, Costs in money: Off");
    await press(/^View/, "menuitemradio");
    // The box keeps the focus, for whoever goes on with the keys.
    expect(document.activeElement).toBe(box(/^QA, Costs in money/));
    expect(server.sent[0]?.body).toEqual({
      changes: [{ feature: "costs", role: "qa", level: "view" }],
    });
    expect(
      screen.getAllByText("QA: costs in money is now View.").length,
    ).toBeGreaterThan(0);
    await press("Undo");
    expect(server.sent[1]?.body).toEqual({
      changes: [{ feature: "costs", role: "qa", level: "off" }],
    });
  });

  it("marks what was changed, and resets a role", async () => {
    const access = table();
    access.knowledge = { ...access.knowledge, qa: "edit" };
    const server = await start(person(["owner"], { access }));
    box("QA, Knowledge: Edit, changed from the default");
    expect(screen.queryByRole("button", { name: /Reset all/ })).toBeNull();
    await press("Reset QA to the default access");
    expect(server.sent).toEqual([
      {
        path: "/access",
        body: {
          changes: [{ feature: "knowledge", role: "qa", level: "view" }],
        },
      },
    ]);
    await press("Undo");
    expect(server.sent[1]?.body).toEqual({
      changes: [{ feature: "knowledge", role: "qa", level: "edit" }],
    });
  });

  it("asks before it resets all roles, with their decisions", async () => {
    const access = table();
    access.knowledge = { ...access.knowledge, qa: "edit", design: "off" };
    const own: AppShort = {
      ...shop,
      decisionRules: {
        what: { roles: ["product", "qa"], rule: "one is enough" },
        look: { roles: ["qa"], rule: "one is enough" },
      },
    };
    const server = await start(person(["owner"], { access }), { apps: [own] });
    await press("Reset all to default");
    const asked = screen.getByRole("alertdialog");
    expect(server.sent).toEqual([]);
    await user.click(within(asked).getByRole("button", { name: "Reset all" }));
    await wait();
    // Each change of the app starts from the one before.
    expect(server.sent.slice(1)).toEqual([
      {
        path: "/apps/a1/decision-rules/what",
        body: { revision: 4, roles: ["product"], rule: "one is enough" },
      },
      {
        path: "/apps/a1/decision-rules/look",
        body: { revision: 5, roles: ["design"], rule: "one is enough" },
      },
    ]);
  });

  it("locks the column of the own role, except for the Owner", async () => {
    await start(person(["admin"]));
    expect(box("Admin, Costs in money: View").disabled).toBe(true);
    expect(box("Admin, Release", "switch").disabled).toBe(true);
    expect(box("QA, Knowledge: View").disabled).toBe(false);
    expect(screen.getByText(/column of your own role/)).toBeTruthy();
  });

  it("only shows, to who may only look", async () => {
    const access = table();
    access.people = { ...access.people, qa: "view" };
    await start(person(["qa"], { access }));
    expect(document.querySelectorAll("[data-box]:enabled")).toHaveLength(0);
    expect(
      screen.getByText(/The Owner or an Admin can change it/),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Reset/ })).toBeNull();
  });

  it("waits for a connection, and says why the server refused", async () => {
    await start(undefined, { state: "offline" });
    expect(document.querySelectorAll("[data-box]:enabled")).toHaveLength(0);
    cleanup();
    const server = await start();
    server.no = new ApiError("not_allowed", "That is not yours.");
    await press("QA, Start an idea", "switch");
    expect(screen.getByRole("alert").textContent).toBe("That is not yours.");
  });
});

describe("decisions", () => {
  it("are given to a role in the app that is shown", async () => {
    const server = await start(undefined, {
      apps: [shop, { ...shop, id: "a2", name: "Till", revision: 9 }],
    });
    screen.getByText("Decisions in Shop");
    await press("Another app");
    await press("Till");
    await press("QA, Release", "switch");
    expect(server.sent).toEqual([
      {
        path: "/apps/a2/decision-rules/release",
        body: { revision: 9, roles: ["lead", "qa"], rule: "one is enough" },
      },
    ]);
  });

  it("keep at least one role", async () => {
    const server = await start();
    await press("Design, Look", "switch");
    expect(server.sent).toEqual([]);
    expect(
      screen.getAllByText(/Someone must be able to decide this/).length,
    ).toBeGreaterThan(0);
  });
});

it("says what else was turned off or on", () => {
  const before = table();
  const off = structuredClone(before);
  for (const key of ["ideas", "early", "start"]) {
    off[key] = { ...off[key], lead: "off" };
  }
  const change = { feature: "ideas", role: "lead", level: "off" } as const;
  expect(said(change, before, off)).toBe(
    "Lead: ideas is now Off. Also off: ideas before they are split into tickets and start an idea.",
  );
  const on = structuredClone(off);
  on.start = { ...on.start, lead: "on" };
  on.ideas = { ...on.ideas, lead: "view" };
  expect(said({ feature: "start", role: "lead", level: "on" }, off, on)).toBe(
    "Lead: start an idea is now On, and ideas is now View.",
  );
  // All of it comes back, the feature before what depends on it.
  expect(back(before, off).map((one) => one.feature)).toEqual([
    "ideas",
    "early",
    "start",
  ]);
  expect(resets(before, ["lead", "qa"])).toEqual([]);
});

it("leaves a decision with a role when a reset would take the last one", () => {
  const app: AppShort = {
    ...shop,
    decisionRules: { look: { roles: ["qa"], rule: "one is enough" } },
  };
  expect(ruleResets(app, ["qa"])).toEqual([]);
  expect(ruleResets(app, ["qa", "design"])[0]?.next.roles).toEqual(["design"]);
});
