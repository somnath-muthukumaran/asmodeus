// @vitest-environment jsdom
import type { Idea, IdeasProgress } from "@asmodeus/contracts";
import { screen, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../../app/api.ts";
import { person, start } from "../../app/testserver.ts";
import { type Session, SessionContext } from "../../lib/session.ts";
import { show, wait } from "../../parts/harness.tsx";
import {
  card,
  idea as inBuild,
  made,
  release,
  ticket,
  today,
} from "../tickets/testing.ts";
import { Ideas } from "./Ideas.tsx";

const product = person(["product"]);
const developer = person(["developer"]);
const alone = person(["owner"], { alone: true });

let world = made();
let progress: IdeasProgress;
let sent: { path: string; body: Record<string, unknown> }[] = [];
let refuses: ApiError | undefined;

const idea = (n: number, part: Partial<Idea> = {}): Idea => ({
  ...inBuild(n),
  ...part,
});

function session(): Session {
  const { api } = world.session;
  const read = api.request;
  const request = async (
    path: string,
    init?: { method?: string; body?: Record<string, unknown> },
  ) => {
    if (init?.method && init.method !== "GET") {
      if (refuses) throw refuses;
      sent.push({ path, body: init.body ?? {} });
      return { effect: "done" };
    }
    if (path === "/idea-progress") return progress;
    if (path.startsWith("/costs/estimate")) {
      return {
        range: { low: 3, high: 12 },
        from: "app",
        spent: 0,
        reserved: 0,
      };
    }
    return read(path);
  };
  Object.assign(api, { request: request as typeof api.request });
  return world.session;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(today);
  start("/ideas");
  world = made();
  sent = [];
  refuses = undefined;
  world.server.ideas = [
    idea(1, {
      state: "new",
      ownerId: "p2",
      title: "Send a receipt",
      problem: "People ask for one.",
      wantedByIds: ["p2", "p3"],
      horizon: "next",
    }),
    idea(2, { state: "discovery", title: "Wallets" }),
    idea(3, { state: "screen_map", screensChange: true, horizon: "now" }),
    idea(4, { state: "split", screensChange: false }),
    idea(5, { title: "Refunds" }),
    idea(6, { state: "done" }),
    idea(7, { state: "declined", title: "Fax support", ownerId: "p2" }),
    idea(8, { state: "cancelled", title: "Old shop" }),
    idea(9, { appId: "a2", title: "Boats" }),
  ];
  world.server.tickets = [
    ticket(1, { ideaId: "i4" }),
    ticket(2, { ideaId: "i5", releaseId: "r1" }),
  ];
  world.server.releases = [release(1)];
  world.server.cards = [card("c", "i2")];
  progress = {
    ideas: [
      { ideaId: "i3", yeses: 1, gates: 3, working: 1 },
      { ideaId: "i5", yeses: 3, gates: 3, working: 0 },
      { ideaId: "i7", yeses: 0, gates: 0, working: 0, why: "Nobody has one." },
    ],
    preparing: [],
  };
});
afterEach(() => {
  vi.useRealTimers();
});

async function open(who = product) {
  // In place of what the outbox does with the server.
  const own = session();
  const view = show(
    <SessionContext value={own}>
      <Ideas />
    </SessionContext>,
    who,
  );
  await wait();
  return view;
}

const group = () => screen.getByRole("group", { name: "Ideas" });
const press = (name: RegExp | string) =>
  userEvent.click(screen.getByRole("button", { name }));
const column = (name: string) => {
  const region = within(group()).getByRole("region", { name });
  return {
    region,
    numbers: [...region.querySelectorAll("article")].map(
      (one) => /IDEA-\d+/.exec(one.textContent ?? "")?.[0],
    ),
  };
};
const numbers = () =>
  [...new Set(group().textContent?.match(/IDEA-\d+/g))].sort();
const list = () => userEvent.click(screen.getByRole("radio", { name: "List" }));

describe("the board", () => {
  it("has six columns, and each idea stands in one", async () => {
    await open();
    screen.getByText("All apps · 7 ideas · 1 needs you");
    expect(
      within(group())
        .getAllByRole("region")
        .map((one) => within(one).getByRole("heading").textContent),
    ).toEqual([
      "New",
      "Discovery",
      "Requirements",
      "Screens",
      "Split into tickets",
      "In build",
    ]);
    expect(column("New").numbers).toEqual(["IDEA-1"]);
    expect(column("Screens").numbers).toEqual(["IDEA-3"]);
    expect(column("In build").numbers).toEqual(["IDEA-5", "IDEA-6", "IDEA-9"]);
    expect(column("Requirements").region.textContent).toContain("Nothing here");
  });

  it("says on a card what it waits for, and its yeses", async () => {
    await open();
    expect(column("Discovery").region.textContent).toContain(
      "Needs you: Plan and price",
    );
    const screens = column("Screens").region;
    expect(screens.textContent).toContain("Agent working");
    expect(within(screens).getByRole("progressbar").textContent ?? "").toBe("");
    expect(screens.textContent).toContain("1 of 3");
  });

  it("shows the same ideas as the list, also after a search", async () => {
    await open();
    const onBoard = numbers();
    await list();
    expect(numbers()).toEqual(onBoard);
    await userEvent.type(screen.getByRole("searchbox"), "refunds");
    await wait();
    expect(numbers()).toEqual(["IDEA-5"]);
    await userEvent.click(screen.getByRole("radio", { name: "Board" }));
    expect(numbers()).toEqual(["IDEA-5"]);
    screen.getByText("All apps · 1 of 7 ideas");
  });

  it("leads from an idea in build to its tickets", async () => {
    await open();
    await press("Open the tickets of Refunds");
    expect(location.pathname + location.search).toBe(
      "/tickets?group=idea&q=IDEA-5",
    );
  });

  it("opens the page of an idea that has started", async () => {
    await open();
    await press("Wallets");
    expect(location.pathname).toBe("/ideas/IDEA-2");
  });
});

describe("the list", () => {
  it("has stage, screens, yeses, tickets and owner", async () => {
    await open();
    await list();
    const row = (number: string) =>
      [...group().querySelectorAll("li")].find((li) =>
        li.textContent?.startsWith(number),
      )?.textContent;
    for (const words of ["Screen map", "Some screens", "1 of 3"]) {
      expect(row("IDEA-3")).toContain(words);
    }
    for (const words of ["No screens", "1 proposed"]) {
      expect(row("IDEA-4")).toContain(words);
    }
    expect(row("IDEA-1")).toContain("People ask for one.");
    expect(row("IDEA-1")).toContain("Not set yet");
    expect(row("IDEA-5")).toContain("1 ticket · GA-R1");
    screen.getByRole("button", { name: "Now" });
    screen.getByRole("button", { name: "Later" });
  });

  it("shows only what is theirs or waits for them with Mine", async () => {
    await open();
    await userEvent.click(screen.getByRole("radio", { name: "Mine" }));
    expect(numbers()).not.toContain("IDEA-1");
    await list();
    expect(numbers()).not.toContain("IDEA-1");
    expect(numbers()).toContain("IDEA-2");
  });
});

describe("a new idea", () => {
  it("can be wanted too, once for each person", async () => {
    await open();
    const want = screen.getByRole("button", { name: /^Want this too/ });
    expect(want.getAttribute("aria-label")).toBe(
      "Want this too, 2 so far: Send a receipt",
    );
    expect(want.getAttribute("aria-pressed")).toBe("false");
    await userEvent.click(want);
    await wait();
    expect(sent).toMatchObject([
      { path: "/commands/want", body: { ideaId: "i1", wanted: true } },
    ]);
  });

  it("is started after a question that says what happens and what it costs", async () => {
    await open(person(["lead"]));
    await press("Start discovery: Send a receipt");
    await wait();
    const ask = screen.getByRole("alertdialog");
    expect(ask.textContent).toContain("Start discovery for Send a receipt?");
    expect(ask.textContent).toContain("about $3 to $12");
    expect(sent).toEqual([]);
    await userEvent.click(
      within(ask).getByRole("button", { name: "Start discovery" }),
    );
    await wait();
    expect(sent).toMatchObject([
      { path: "/commands/start", body: { itemKind: "idea", itemId: "i1" } },
    ]);
  });

  it("says no amount to who may not see money", async () => {
    const access = { ...product.access };
    access.costs = { ...access.costs, product: "off" };
    await open(person(["product"], { access }));
    await press("Start discovery: Send a receipt");
    await wait();
    expect(screen.getByRole("alertdialog").textContent).not.toContain("$");
  });

  it("is declined only with a reason, and can be taken back", async () => {
    await open();
    await press("Decline Send a receipt");
    const dialog = screen.getByRole("dialog");
    expect(dialog.textContent).toContain("Kim Sand sees your reason in Inbox.");
    const go = within(dialog).getByRole("button", { name: "Decline" });
    await userEvent.click(go);
    within(dialog).getByText("Say why it is not going ahead.");
    expect(sent).toEqual([]);
    await userEvent.type(within(dialog).getByRole("textbox"), " Too early. ");
    await userEvent.click(go);
    await wait();
    expect(sent).toMatchObject([
      {
        path: "/commands/decline",
        body: { ideaId: "i1", reason: "Too early." },
      },
    ]);
    expect(screen.queryByRole("dialog")).toBeNull();
    await press("Undo");
    await wait();
    expect(sent[1]).toMatchObject({
      path: "/commands/reopen",
      body: { ideaId: "i1" },
    });
  });

  it("keeps the reason when the server refuses it", async () => {
    await open();
    await press("Decline Send a receipt");
    await userEvent.type(screen.getByRole("textbox"), "Too early.");
    refuses = new ApiError("wrong_step", "This idea has started.");
    await userEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "Decline",
      }),
    );
    await wait();
    screen.getByText("This idea has started.");
    expect(screen.getByRole<HTMLTextAreaElement>("textbox").value).toBe(
      "Too early.",
    );
  });

  it("opens with what was written about it", async () => {
    await open();
    await press("Send a receipt");
    const dialog = screen.getByRole("dialog");
    expect(dialog.textContent).toContain("People ask for one.");
    expect(dialog.textContent).toContain("2 votes");
    await userEvent.click(
      within(dialog).getByRole("button", { name: /^Decline/ }),
    );
    screen.getByRole("dialog", { name: "Decline Send a receipt?" });
  });

  it("offers neither to who may not start ideas", async () => {
    await open(person(["design"]));
    screen.getByRole("button", { name: /^Want this too/ });
    expect(screen.queryByRole("button", { name: /^Decline/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Start/ })).toBeNull();
    await press(/^Not going ahead/);
    screen.getByText(/Nobody has one/);
    expect(screen.queryByRole("button", { name: /^Reopen/ })).toBeNull();
  });
});

describe("not going ahead", () => {
  it("keeps declined and cancelled ideas with the reason", async () => {
    await open();
    expect(numbers()).not.toContain("IDEA-7");
    screen.getByText("2 ideas · declined or cancelled, with the reason");
    await press("Not going ahead");
    screen.getByText("IDEA-7 · Declined: Nobody has one.");
    expect(
      screen.queryByRole("button", { name: "Reopen Old shop" }),
    ).toBeNull();
    await press("Reopen Fax support");
    await wait();
    expect(sent).toMatchObject([
      { path: "/commands/reopen", body: { ideaId: "i7" } },
    ]);
  });

  it("opens by itself when a search finds one there", async () => {
    await open();
    await userEvent.type(screen.getByRole("searchbox"), "fax");
    await wait();
    screen.getByRole("button", { name: "Reopen Fax support" });
  });
});

describe("who sees an idea only when it has tickets", () => {
  it("reads how many are being prepared, and no title", async () => {
    world.server.ideas = [idea(5, { title: "Refunds" })];
    progress = {
      ideas: [],
      preparing: [
        { appId: "a1", ideas: 2 },
        { appId: "a2", ideas: 1 },
      ],
    };
    await open(developer);
    screen.getByText(
      "You see an idea when its tickets are ready. 3 more are being prepared.",
    );
    expect(
      within(group())
        .getAllByRole("region")
        .map((one) => one.textContent),
    ).toEqual([
      "New0Nothing here",
      "Being prepared3You see an idea when its tickets are ready.",
      expect.stringMatching(/^In build1.*Refunds/),
    ]);
    screen.getByText("All apps · 1 idea");
  });
});

describe("what the page can be", () => {
  it("is empty, loading, wrong, or without a match", async () => {
    world.server.ideas = [];
    progress = { ideas: [], preparing: [] };
    const view = await open();
    screen.getByText("No ideas yet");
    view.unmount();

    world = made();
    world.server.down = true;
    const wrong = await open();
    screen.getByText("The server does not answer.");
    screen.getByRole("button", { name: "Try again" });
    wrong.unmount();
  });

  it("offers to clear a search without a match", async () => {
    await open();
    await userEvent.type(screen.getByRole("searchbox"), "zebra");
    await wait();
    screen.getByText("Nothing matches “zebra”");
    await press("Clear search and filters");
    await wait();
    expect(numbers()).toHaveLength(7);
  });

  it("hides owners, votes and Mine from who works alone", async () => {
    await open(alone);
    expect(screen.queryByRole("radio", { name: "Mine" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Want/ })).toBeNull();
    expect(group().textContent).not.toContain("Kim Sand");
    await list();
    expect(group().textContent).not.toContain("Owner");
  });
});
