// @vitest-environment jsdom
import type { Chat, Idea, Release, Screen, Ticket } from "@asmodeus/contracts";
import { act, render, screen, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Frame } from "../Frame.tsx";
import { person, secret, server, start, table } from "../testserver.ts";
import { entriesOf, found } from "./entries.ts";
import { itemAt } from "./recent.ts";

// These tests are about the box: the pages stand empty.
vi.mock("../content.tsx", () => ({ content: {} }));
vi.mock("../../shell/index.ts", () => ({
  inApp: () => false,
  watchLinks: () => () => {},
}));

const app = (id: string, name: string, key: string) => ({
  id,
  name,
  key,
  strategy: "mvp",
  archived: false,
  repositories: [],
});
const idea = (n: number, title: string, appId = "a1") =>
  ({ id: `i${n}`, number: `IDEA-${n}`, title, appId, state: "new" }) as Idea;
const ticket = (number: string, title: string, appId = "a1") =>
  ({ id: number, number, title, appId, state: "in_dev" }) as Ticket;

function ready(at = "/", me = person(["owner"])) {
  start(at);
  server.me = me;
  Object.assign(server.answers, {
    "/apps": [app("a1", "Shop Front", "SHF"), app("a2", "Sandbox", "BOX")],
    "/ideas": [idea(7, "Partial refunds"), idea(8, "Loyalty", "a2")],
    "/tickets": [
      ticket("SHF-131", "Refund button"),
      ticket("SHF-13", "Search box"),
      ticket("BOX-2", "Refund test", "a2"),
    ],
    "/releases": [
      {
        id: "r1",
        number: "SHF-R1",
        name: "Refunds",
        appId: "a1",
        state: "planned",
      } as Release,
    ],
    "/designs": {
      items: [],
      screens: [
        {
          id: "s1",
          name: "Refund form",
          flow: "Refunds",
          appId: "a1",
          state: "in_review",
          files: {},
        } as unknown as Screen,
      ],
    },
    "/chats": [
      { id: "c1", title: "How refunds work", last: "They go back." } as Chat,
      { id: "c2", title: "Refund, removed", last: "", removed: true } as Chat,
    ],
    "/people": [
      { id: "p2", name: "Kim Refundo", roles: ["qa"], status: "active" },
      { id: "p3", name: "Refun Gone", roles: ["qa"], status: "deactivated" },
    ],
    "/runs": { runs: [{ state: "working", stage: "build" }] },
    "/inbox": {
      cards: [
        {
          decision: { id: "d1", itemId: "BOX-2", state: "waiting" },
          waitsForIds: ["p1"],
        },
        {
          decision: { id: "d2", itemId: "SHF-13", state: "waiting" },
          waitsForIds: ["p2"],
        },
      ],
    },
  });
}
const mac = /Mac/.test(navigator.platform);
const keys = mac ? "{Meta>}k{/Meta}" : "{Control>}k{/Control}";
const settle = (ms = 30) =>
  act(() => new Promise((done) => setTimeout(done, ms)));
async function open() {
  render(<Frame url="http://127.0.0.1:5000" secret={secret} />);
  await screen.findByRole("heading", { level: 1 });
  await settle();
  await userEvent.keyboard(keys);
  await settle();
}
const type = async (text: string) => {
  await userEvent.keyboard(text);
  await settle();
};
const box = () => screen.getByRole("dialog");
const group = (name: string) => within(box()).getByRole("group", { name });
const names = () =>
  within(box())
    .queryAllByRole("option")
    .map((one) => one.textContent ?? "");
const at = () => location.pathname + location.search;

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("Jump to", () => {
  it("shows first what needs the person and what was opened last", async () => {
    ready("/tickets/SHF-131?tab=changes");
    await open();
    expect(group("Needs you").textContent).toContain("Refund test BOX-2");
    // It waits for somebody else.
    expect(group("Needs you").textContent).not.toContain("SHF-13");
    expect(group("Recent").textContent).toContain("Refund button SHF-131");
    expect(group("Recent").textContent).toContain("In dev");
    expect(group("Recent").textContent).toContain("just now");
    within(group("Create")).getByRole("option", { name: /New idea/ });
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("finds each kind with its state, and opens it with Enter", async () => {
    ready();
    await open();
    await type("refund");
    expect(names()[0]).toContain("Refund");
    const all = box().textContent;
    for (const one of ["Partial refunds IDEA-7", "Refunds SHF-R1", "Planned"])
      expect(all).toContain(one);
    expect(group("Designs").textContent).toContain("Waits for a yes");
    expect(all).toContain("How refunds work");
    expect(group("People").textContent).toContain("Kim Refundo");
    expect(all).not.toContain("removed");
    expect(all).not.toContain("Gone");
    expect(screen.getByRole("status").textContent).toContain(
      "7 results in all apps",
    );
    await userEvent.keyboard("{Enter}");
    await settle();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(at()).toMatch(/^\/(tickets|releases|designs)\//);
    // The new page has the focus, as after a press on a link.
    expect(document.activeElement).toBe(
      screen.getByRole("heading", { level: 1 }),
    );
  });

  it("understands a number without its dash, in every app", async () => {
    ready();
    localStorage.setItem("asmodeus.prefs.p1", JSON.stringify({ app: "a2" }));
    await open();
    await type("shf131");
    expect(names()).toHaveLength(1);
    expect(names()[0]).toContain("Refund button SHF-131Shop Front");
    await userEvent.keyboard("{Enter}");
    expect(at()).toBe("/tickets/SHF-131");
  });

  it("looks in the open app, and everywhere after Backspace", async () => {
    ready();
    localStorage.setItem("asmodeus.prefs.p1", JSON.stringify({ app: "a1" }));
    await open();
    expect(screen.getByRole("status").textContent).toBe(
      "Showing Shop Front and shared",
    );
    await type("loyalty");
    screen.getByText("Nothing matches “loyalty”");
    await userEvent.click(
      screen.getByRole("option", { name: /Search all apps/ }),
    );
    await settle();
    expect(names()[0]).toContain("Loyalty IDEA-8Sandbox");
    await userEvent.clear(screen.getByRole("combobox"));
    await userEvent.keyboard("{Backspace}");
    await settle();
    expect(screen.getByRole("status").textContent).toContain("Shop Front");
  });

  it("shows one kind alone, with the number of its results", async () => {
    ready();
    server.answers["/tickets"] = Array.from({ length: 80 }, (_, n) =>
      ticket(`SHF-${n + 1}`, `Refund ${n}`),
    );
    await open();
    await type("refund");
    await userEvent.click(
      within(group("Tickets")).getByRole("option", { name: /Show all 80/ }),
    );
    await settle();
    expect(names()).toHaveLength(50);
    expect(screen.getByRole("status").textContent).toBe(
      "The first 50 of 80. Type more to find the others.",
    );
    await userEvent.tab();
    expect(
      screen.getByRole("button", { name: /Releases/, pressed: true })
        .textContent,
    ).toBe("Releases1");
  });

  it("has nothing that the person may not see, also not in a count", async () => {
    const access = table();
    access.releases = { ...access.releases, qa: "off" } as never;
    access.designs = { ...access.designs, qa: "off" } as never;
    for (const key of ["models", "skills", "instr", "tools"] as const)
      access[key] = { ...access[key], qa: "off" } as never;
    ready("/", person(["qa"], { access }));
    // The server gives these to nobody without the right.
    Object.assign(server.answers, { "/releases": [], "/designs": undefined });
    // Opened once, and not in any list any more.
    localStorage.setItem(
      "asmodeus.recent.p1",
      JSON.stringify([{ key: "idea:IDEA-99", at: "2026-01-01T00:00:00Z" }]),
    );
    await open();
    const filters = within(within(box()).getByRole("group", { name: "Show" }))
      .getAllByRole("button")
      .map((one) => one.textContent);
    expect(filters).not.toContain("Releases");
    expect(filters).not.toContain("Designs");
    expect(filters).not.toContain("Agents");
    expect(box().textContent).not.toContain("IDEA-99");
    await type("builder");
    expect(screen.getByRole("status").textContent).toBe(
      "0 results in all apps",
    );
    await userEvent.clear(screen.getByRole("combobox"));
    await type("people and roles");
    expect(box().textContent).not.toContain("Settings ›");
  });

  it("has no people for one who works alone", async () => {
    ready("/", person(["owner"], { alone: true }));
    await open();
    await type("kim");
    expect(box().textContent).not.toContain("Kim");
    expect(screen.queryByRole("button", { name: /^People/ })).toBeNull();
  });

  it("keeps what was loaded without a connection", async () => {
    ready();
    await open();
    await userEvent.keyboard("{Escape}");
    server.down = true;
    await userEvent.keyboard(keys);
    await settle();
    await type("loyalty");
    expect(names()[0]).toContain("Loyalty");
  });

  it("says which list could not be loaded, and finds the rest", async () => {
    ready();
    const answer = fetch;
    vi.stubGlobal("fetch", (...asked: Parameters<typeof fetch>) =>
      String(asked[0]).endsWith("/tickets")
        ? Promise.reject(new TypeError("no answer"))
        : answer(...asked),
    );
    await open();
    expect(within(box()).getByRole("alert").textContent).toBe(
      "Tickets could not be loaded.",
    );
    await type("loyalty");
    expect(names()[0]).toContain("Loyalty");
  });

  it("stays closed during Setup", async () => {
    ready("/setup");
    await open();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("stays closed while another dialog is open", async () => {
    ready();
    const other = document.createElement("div");
    other.setAttribute("role", "dialog");
    document.body.append(other);
    await open();
    expect(screen.getAllByRole("dialog")).toEqual([other]);
    other.remove();
    await userEvent.keyboard(keys);
    expect(box()).not.toBe(other);
  });
});

describe("the index", () => {
  it("answers fast with 10,000 things", () => {
    const tickets = Array.from({ length: 10_000 }, (_, n) =>
      ticket(`SHF-${n + 1}`, `Refund of the order ${n}`),
    );
    const entries = entriesOf({ tickets }, person(["owner"]));
    const before = performance.now();
    const hits = found(entries, "order 99", {});
    // Far more than it needs, so that a busy computer does not fail it.
    expect(performance.now() - before).toBeLessThan(100);
    expect(hits).toHaveLength(111);
    expect(found(entries, "shf9999", {})[0]?.title).toContain("9998");
  });

  it("finds the written pages of an app with their folder", () => {
    const line = { folder: "f", state: "current" } as const;
    const tree = {
      folders: [{ id: "f", name: "Product", holds: true }],
      pages: [
        { ...line, id: "k1", kind: "written" as const, title: "Glossary" },
        { ...line, id: "k2", kind: "document" as const, title: "Glossy brief" },
      ],
      gaps: [],
    };
    const entries = entriesOf(
      { knowledge: { appId: "a1", tree } },
      person(["owner"]),
    );
    const hits = found(entries, "glos", {});
    expect(hits.map(({ title, note, to }) => [title, note, to])).toEqual([
      ["Glossary", "Knowledge › Product", "/knowledge?page=k1"],
    ]);
  });

  it("puts a whole number first, then what begins with the words", () => {
    const entries = entriesOf(
      {
        tickets: [
          ticket("SHF-100", "About box 13"),
          ticket("SHF-13", "Search"),
          ticket("SHF-3", "Box"),
          ticket("SHF-4", "Inbox"),
        ],
      },
      person(["owner"]),
    );
    const titles = (search: string) =>
      found(entries, search, {})
        .filter((one) => one.kind === "ticket")
        .map((one) => one.title);
    expect(titles("shf-13")).toEqual(["Search"]);
    expect(titles("box")).toEqual(["Box", "About box 13", "Inbox"]);
  });

  it("knows an item by its address, and no list", () => {
    expect(itemAt("/tickets/SHF-1?tab=changes")).toBe("ticket:SHF-1");
    expect(itemAt("/ideas/IDEA-7")).toBe("idea:IDEA-7");
    expect(itemAt("/releases/SHF-R1")).toBe("release:SHF-R1");
    expect(itemAt("/?chat=c1")).toBe("chat:c1");
    expect(itemAt("/designs/workspace?file=s1&state=main")).toBe("design:s1");
    for (const list of ["/", "/?new", "/tickets", "/running/T1", "/nowhere"])
      expect(itemAt(list)).toBeUndefined();
  });
});
