// @vitest-environment jsdom
import {
  type Strategy,
  type StrategyList,
  type StrategyRow,
  strategyDefaults,
} from "@asmodeus/contracts";
import { cleanup, screen, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type Api, ApiError } from "../../../app/api.ts";
import { person, table } from "../../../app/testserver.ts";
import { type Connection, connectionOf } from "../../../lib/connection.ts";
import { Outbox } from "../../../lib/outbox.ts";
import { type Session, SessionContext } from "../../../lib/session.ts";
import { frame, show, wait } from "../../../parts/harness.tsx";
import { Strategies } from "./Strategies.tsx";

const owner = person(["owner"]);
const alone = person(["owner"], { alone: true });
const of = (key: string) => strategyDefaults.strategies[key] as Strategy;

const list = (): StrategyList => ({
  defaultKey: "production",
  defaultChosen: false,
  strategies: ["production", "mvp", "prototype", "spike"].map((key) => ({
    key,
    base: key,
    edited: false,
    strategy: of(key),
    apps:
      key === "production"
        ? [{ id: "a1", name: "Green Apples" }]
        : key === "prototype"
          ? [{ id: "a2", name: "Blue Boats" }]
          : [],
  })),
});
const own: StrategyRow = {
  key: "own-1",
  base: "mvp",
  madeBy: "p1",
  edited: false,
  strategy: { ...of("mvp"), name: "Our tools", custom: true },
  apps: [],
};

/** A server that keeps what it is told, as the real one does. */
function made(state: Connection["state"] = "online") {
  const server = {
    list: list() as StrategyList | undefined,
    sent: [] as { method: string; path: string; body: unknown }[],
    no: undefined as ApiError | undefined,
  };
  const at = (key: string) =>
    server.list?.strategies.find((r) => r.key === key) as StrategyRow;
  const answer = (method: string, path: string, body: unknown) => {
    const [, , key = "", what] = path.split("/");
    const now = server.list as StrategyList;
    if (path === "/default-strategy")
      now.defaultKey = (body as { strategy: string }).strategy;
    else if (path.startsWith("/apps/")) {
      const app = now.strategies
        .flatMap((r) => r.apps ?? [])
        .find((a) => a.id === key) as { id: string; name: string };
      for (const r of now.strategies)
        r.apps = r.apps?.filter((a) => a !== app) ?? [];
      at((body as { strategy: string }).strategy).apps?.push(app);
    } else if (method === "POST" && what !== "reset") {
      const { copyOf, name } = body as { copyOf: string; name: string };
      now.strategies.push({
        ...own,
        strategy: { ...at(copyOf).strategy, name, custom: true },
      });
    } else if (method === "DELETE")
      now.strategies = now.strategies.filter((r) => r.key !== key);
    else if (what === "reset")
      Object.assign(at(key), { edited: false, strategy: of(key) });
    else if (method === "PUT")
      Object.assign(at(key), { edited: true, strategy: body });
    return structuredClone(now);
  };
  const api = {
    request: async (
      path: string,
      { method = "GET", body }: { method?: string; body?: unknown } = {},
    ) => {
      if (method !== "GET") server.sent.push({ method, path, body });
      if (server.no) throw server.no;
      if (!server.list) throw new ApiError("internal", "It broke.");
      return answer(method, path, body);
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
  history.replaceState(null, "", `/settings/strategies${at}`);
  const view = show(
    <SessionContext value={world.session}>
      <Strategies />
    </SessionContext>,
    me,
  );
  await wait();
  return view;
};
const user = userEvent.setup();
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const press = async (name: string | RegExp) => {
  await user.click(button(name));
  await wait();
};
const last = () => world.server.sent.at(-1);
const bar = () => screen.queryByRole("region", { name: "Unsaved changes" });

beforeEach(() => {
  localStorage.clear();
  world = made();
});
afterEach(cleanup);

describe("the list", () => {
  it("shows all strategies with their yeses, time, price and apps", async () => {
    await open("", alone);
    const all = screen.getByRole("group", { name: "Strategies" });
    const text = all.textContent ?? "";
    for (const words of [
      "Production",
      "Default",
      "Green Apples",
      "about 2.6 h",
      "about $28",
      "No app follows it",
    ])
      expect(text).toContain(words);
    expect(text).toContain("Your yeses");
    expect(
      within(screen.getByRole("region", { name: "Strategies side by side" }))
        .getAllByRole("columnheader")
        .map((h) => h.textContent),
    ).toEqual(["Property", "ProductionShown", "MVP", "Prototype", "Spike"]);
  });

  it("shows another one beside the list and opens it", async () => {
    await open();
    expect(
      screen.getByRole("complementary", { name: "Preview of Production" }),
    ).toBeTruthy();
    await user.click(
      within(
        screen.getByRole("region", { name: "Strategies side by side" }),
      ).getByRole("button", { name: "MVP" }),
    );
    const beside = screen.getByRole("complementary", {
      name: "Preview of MVP",
    });
    expect(beside.textContent).toContain("What it does not do:");
    expect(beside.textContent).toContain(
      "Only the critical checks have tests.",
    );
    await press("Open MVP");
    expect(frame.address).toBe("/settings/strategies?open=mvp");
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("MVP");
  });

  it("is loading, broken, and works again", async () => {
    world.server.list = undefined;
    await open();
    expect(screen.getByText("It broke.")).toBeTruthy();
    world.server.list = list();
    await press("Try again");
    expect(screen.getByRole("group", { name: "Strategies" })).toBeTruthy();
  });

  it("offers no change to those who may only look, and names who can", async () => {
    const access = table();
    access.settings = { owner: "edit", admin: "edit", qa: "view" };
    await open("?open=mvp", person(["qa"], { access }));
    expect(
      screen.getByText(/The Owner or an Admin can change this/),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Duplicate" })).toBeNull();
    expect(screen.queryByRole("radio", { name: "Light" })).toBeNull();
    // The names come from the table, not from the page.
    cleanup();
    access.settings = { owner: "edit", lead: "edit", qa: "view" };
    await open("", person(["qa"], { access }));
    expect(screen.queryByRole("button", { name: /New strategy/ })).toBeNull();
    expect(
      screen.getAllByText(/The Owner or the Lead can/).length,
    ).toBeGreaterThan(0);
  });

  it("waits with changes while there is no connection", async () => {
    world = made("offline");
    world.session.last.set("/strategies", list());
    await open();
    expect(button(/New strategy/)).toHaveProperty("disabled", true);
    expect(button("Duplicate")).toHaveProperty("disabled", true);
  });
});

describe("own strategies", () => {
  it("makes one as a copy, with a name", async () => {
    await open();
    await user.click(button(/New strategy/));
    await user.click(screen.getByRole("menuitem", { name: /MVP/ }));
    const name = screen.getByRole("textbox", { name: "Name" });
    expect(name).toHaveProperty("value", "MVP copy");
    await user.clear(name);
    await user.type(name, "Our tools");
    await press("Make the copy");
    expect(last()).toEqual({
      method: "POST",
      path: "/strategies",
      body: { copyOf: "mvp", name: "Our tools" },
    });
    expect(frame.address).toBe("/settings/strategies?open=own-1");
    expect(screen.getByText("Custom")).toBeTruthy();
    expect(screen.getAllByText(/Made Our tools\./).length).toBeGreaterThan(0);
  });

  it("shows why a name is refused", async () => {
    await open();
    await press("Duplicate");
    world.server.no = new ApiError(
      "invalid",
      "Another strategy has this name.",
    );
    await press("Make the copy");
    expect(screen.getByText("Another strategy has this name.")).toBeTruthy();
  });

  it("asks before it deletes one, and only an own one", async () => {
    world.server.list?.strategies.push(structuredClone(own));
    await open("?show=mvp");
    expect(screen.queryByRole("button", { name: "Delete" })).toBeNull();
    cleanup();
    await open("?open=own-1");
    await press("Delete");
    expect(last()).toBeUndefined();
    await press("Delete strategy");
    expect(last()?.method).toBe("DELETE");
    expect(frame.address).toBe("/settings/strategies");
  });

  it("changes the default after a question, and takes it back", async () => {
    await open("?show=mvp");
    await press("Make default");
    expect(screen.getByRole("alertdialog").textContent).toContain(
      "New apps start in MVP. Apps that already follow a strategy keep it.",
    );
    await user.click(
      within(screen.getByRole("alertdialog")).getByRole("button", {
        name: "Make default",
      }),
    );
    await wait();
    expect(last()?.body).toEqual({ strategy: "mvp" });
    await press("Undo");
    expect(last()?.body).toEqual({ strategy: "production" });
  });
});

describe("changing one", () => {
  it("keeps the changes as a draft until they are saved", async () => {
    await open("?open=mvp&tab=limits");
    expect(bar()).toBeNull();
    await press(/Increase Limit for a ticket/);
    expect(bar()?.textContent).toContain("Unsaved changes to MVP");
    cleanup();
    await open();
    expect(
      within(screen.getByRole("group", { name: "Strategies" })).getByText(
        "Not saved",
      ),
    ).toBeTruthy();
    cleanup();
    await open("?open=mvp");
    await press("Save");
    expect(last()).toEqual({
      method: "PUT",
      path: "/strategies/mvp",
      body: { ...of("mvp"), ticketBudgetUSD: 21 },
    });
    expect(bar()).toBeNull();
    expect(screen.getByText("Edited")).toBeTruthy();
    await press("Undo");
    expect(last()?.body).toEqual(of("mvp"));
  });

  it("brings a built-in one back to its first form", async () => {
    const mvp = world.server.list?.strategies[1] as StrategyRow;
    Object.assign(mvp, {
      edited: true,
      strategy: { ...of("mvp"), copiesAtOnce: 9 },
    });
    await open("?open=mvp");
    await press("Reset to built-in");
    await press("Reset");
    expect(last()?.path).toBe("/strategies/mvp/reset");
    expect(screen.queryByText("Edited")).toBeNull();
  });

  it("explains what does not fit, and does not save it", async () => {
    await open("?open=mvp&tab=quality");
    await user.click(screen.getByRole("radio", { name: "No review" }));
    expect(bar()?.textContent).toContain(
      "Work that goes into main needs at least one Reviewer.",
    );
    expect(button("Save")).toHaveProperty("disabled", true);
    // Work that stays out of main needs none.
    await user.click(
      screen.getByRole("radio", { name: "Its own branch, never main" }),
    );
    expect(button("Save")).toHaveProperty("disabled", false);
    await press("Save");
    expect(last()?.body).toMatchObject({
      note: true,
      lands: "proto",
      reviewers: { normal: 0, risky: 0, small: 0 },
      gates: { what: "none", look: "none", plan_price: "none" },
    });
  });

  it("says where a problem is that another tab holds", async () => {
    await open("?open=mvp");
    await user.click(
      within(
        screen.getByRole("radiogroup", { name: "Requirements runs" }),
      ).getByRole("radio", { name: "Off" }),
    );
    expect(bar()?.textContent).toContain(
      "needs the requirements and the split",
    );
    await user.click(screen.getByRole("tab", { name: "Limits" }));
    expect(bar()?.textContent).toContain("Change it under Stages.");
    await press("Discard");
    expect(bar()).toBeNull();
    expect(last()).toBeUndefined();
  });

  it("lets a gate go on by itself, and who tries be chosen", async () => {
    await open("?open=mvp");
    await user.click(button("What: A person"));
    await user.click(
      screen.getByText("Goes on by itself", { selector: "[role=dialog] *" }),
    );
    await user.click(button("Try and accept: The risky ones and the last"));
    await user.click(
      screen.getByText("Only the risky ones", { selector: "[role=dialog] *" }),
    );
    await press("Save");
    expect(last()?.body).toMatchObject({
      gates: { what: "auto", look: "person", plan_price: "person" },
      tries: "risky",
      reviewers: { risky: 3 },
    });
  });

  it("shows as fixed what holds in every strategy", async () => {
    await open("?open=mvp");
    const rows = screen.getAllByRole("row");
    for (const name of ["Review", "Build", "Merge", "Tests"]) {
      const row = rows.find((r) =>
        within(r).queryByRole("rowheader")?.textContent?.startsWith(name),
      );
      expect(within(row as HTMLElement).queryByRole("radio")).toBeNull();
    }
    await user.click(screen.getByRole("tab", { name: "Quality" }));
    expect(
      screen.getByRole("region", { name: "Always on, in every strategy" })
        .textContent,
    ).toContain("get three Reviewers and wait for a yes");
  });

  it("asks before it leaves with changes, and keeps them", async () => {
    await open("?open=mvp&tab=limits");
    await press(/Increase Agents at once/);
    await press("Strategies");
    expect(bar()?.textContent).toContain("Leave MVP with unsaved changes?");
    await press("Leave for now");
    expect(frame.address).toBe("/settings/strategies?show=mvp");
    expect(screen.getByText("Not saved")).toBeTruthy();
  });

  it("keeps the changes when the server refuses them", async () => {
    await open("?open=mvp&tab=limits");
    await press(/Increase Agents at once/);
    world.server.no = new ApiError("internal", "The server does not answer.");
    await press("Save");
    expect(bar()?.textContent).toContain("The server does not answer.");
    expect(button("Save")).toHaveProperty("disabled", false);
  });
});

describe("the apps of one", () => {
  it("moves an app only after it listed what stops", async () => {
    await open("?open=prototype&tab=apps");
    await press("Move Green Apples here");
    const dialog = screen.getByRole("dialog");
    expect(dialog.textContent).toContain(
      "Move Green Apples from Production to Prototype?",
    );
    expect(dialog.textContent).toContain("These checks stop for Green Apples");
    expect(dialog.textContent).toContain("Work no longer lands on main");
    expect(dialog.textContent).toContain(
      "Work already running keeps Production",
    );
    expect(last()).toBeUndefined();
    await press("Move Green Apples");
    expect(last()).toEqual({
      method: "PUT",
      path: "/apps/a1/strategy",
      body: { strategy: "prototype" },
    });
    await press("Undo");
    expect(last()?.body).toEqual({ strategy: "production" });
  });

  it("lists what starts, too", async () => {
    await open("?open=mvp&tab=apps");
    await press("Move Blue Boats here");
    expect(screen.getByRole("dialog").textContent).toContain(
      "These checks start for Blue Boats",
    );
  });

  it("does not move an app to changes that are not saved", async () => {
    await open("?open=mvp&tab=limits");
    await press(/Increase Agents at once/);
    await user.click(screen.getByRole("tab", { name: /Apps/ }));
    expect(button("Move Blue Boats here")).toHaveProperty("disabled", true);
  });
});

it("says when a strategy is gone", async () => {
  await open("?open=own-9");
  expect(
    screen.getByText("This strategy does not exist any more."),
  ).toBeTruthy();
  await press("All strategies");
  expect(frame.address).toBe("/settings/strategies");
});
