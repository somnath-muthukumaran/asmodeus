// @vitest-environment jsdom
import { act, screen, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { person, start } from "../../app/testserver.ts";
import { SessionContext } from "../../lib/session.ts";
import { frame, show, wait } from "../../parts/harness.tsx";
import { Home } from "./Home.tsx";
import { chat, made, today } from "./testing.ts";
import { greeting } from "./words.ts";

const me = person(["developer"]);
let world = made();

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(today);
  start("/");
  world = made();
});
afterEach(() => {
  vi.useRealTimers();
});

const page = (session = world.session) => (
  <SessionContext value={session}>
    <Home />
  </SessionContext>
);
async function open(session = world.session) {
  const view = show(page(session), me);
  await wait();
  return view;
}

const box = () =>
  screen.getByRole<HTMLTextAreaElement>("textbox", {
    name: "What do you want to build, change or know?",
  });
const press = (name: string | RegExp) =>
  userEvent.click(screen.getByRole("button", { name }));
const rows = () =>
  within(screen.getByRole("list", { name: "Your chats" }))
    .getAllByRole("listitem")
    .map((row) => /Chat \d+/.exec(row.textContent ?? "")?.[0]);
const six = () => {
  world.server.chats = [1, 2, 3, 4, 5, 6].map((n) =>
    chat(n, n % 2 ? { appId: "a1" } : {}),
  );
};

describe("the head of the page", () => {
  it("greets by the time of day and the first name", async () => {
    expect(greeting(new Date(2026, 0, 1, 9), "Robin Vale")).toBe(
      "Good morning, Robin",
    );
    expect(greeting(new Date(2026, 0, 1, 19), "Robin")).toBe(
      "Good evening, Robin",
    );
    await open();
    screen.getByRole("heading", { level: 1, name: "Good afternoon, Robin" });
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(box().placeholder).toBe(box().getAttribute("aria-label"));
  });

  it.each([
    [1, "1 decision waits in Inbox"],
    [3, "3 decisions wait in Inbox"],
  ])("leads to Inbox with %i waiting", async (count, words) => {
    world.server.decisions = count;
    await open();
    await press(words);
    expect(location.pathname).toBe("/inbox");
  });

  it("says nothing about Inbox when nothing waits", async () => {
    await open();
    expect(screen.queryByRole("button", { name: /in Inbox/ })).toBeNull();
  });
});

describe("the app of a new chat", () => {
  it("is the one of the sidebar, can be changed and taken away", async () => {
    localStorage.setItem("asmodeus.prefs.p1", JSON.stringify({ app: "a1" }));
    await open();
    await press(/in Green Apples/);
    await press(/Blue Boats/);
    screen.getByRole("button", { name: /in Blue Boats/ });
    await press("Remove the app");
    screen.getByRole("button", { name: "Pick an app" });
    await userEvent.type(box(), "Just asking{Enter}");
    await wait();
    expect(world.server.sent[0]?.body).not.toHaveProperty("appId");
  });

  it("goes with the message", async () => {
    localStorage.setItem("asmodeus.prefs.p1", JSON.stringify({ app: "a2" }));
    await open();
    await userEvent.type(box(), "Add a filter{Enter}");
    await wait();
    expect(world.server.sent[0]?.body).toMatchObject({ appId: "a2" });
  });
});

describe("the shortcuts", () => {
  it("put the start of a sentence into the box and focus it", async () => {
    await open();
    await press("Report a bug");
    expect(box().value).toBe("I found a bug: ");
    expect(document.activeElement).toBe(box());
    // A start that was not written on may change.
    await press("Start an idea");
    expect(box().value).toBe("I have an idea: ");
  });

  it("never write over the text of the person", async () => {
    await open();
    await userEvent.type(box(), "My own words");
    await press("Change a screen");
    await press("Ask about the code");
    expect(box().value).toBe("My own words");
    expect(document.activeElement).toBe(box());
  });
});

describe("the question about technical details", () => {
  const asked = () => screen.queryByText("Show technical details?");

  it.each([
    ["Keep it plain", false],
    ["Show them", true],
  ])("is asked once: %s", async (answer, technical) => {
    const view = await open();
    await press(answer);
    expect(asked()).toBeNull();
    expect(document.activeElement).toBe(box());
    const prefs = localStorage.getItem("asmodeus.prefs.p1") ?? "";
    expect(JSON.parse(prefs).technical).toBe(technical);
    // Also after a restart.
    view.unmount();
    await open();
    expect(asked()).toBeNull();
  });
});

describe("your chats", () => {
  it("lists the last five with what was said and when", async () => {
    six();
    await open();
    expect(rows()).toEqual([1, 2, 3, 4, 5].map((n) => `Chat ${n}`));
    screen.getByRole("button", { name: /^Chat 1Said in 11 min$/ });
    expect(screen.queryByRole("searchbox")).toBeNull();
  });

  it("filters, shows all and searches", async () => {
    six();
    await open();
    await userEvent.click(screen.getByRole("radio", { name: "In apps" }));
    expect(rows()).toEqual(["Chat 1", "Chat 3", "Chat 5"]);
    await userEvent.click(screen.getByRole("radio", { name: "Not in an app" }));
    expect(rows()).toEqual(["Chat 2", "Chat 4", "Chat 6"]);
    await userEvent.click(screen.getByRole("radio", { name: "All" }));
    await press("Show all 6 chats");
    expect(rows()).toHaveLength(6);
    const search = screen.getByRole("searchbox", { name: "Search chats" });
    await userEvent.type(search, "chat 6");
    expect(rows()).toEqual(["Chat 6"]);
    await userEvent.type(search, "x");
    screen.getByText("No chats match “chat 6x”.");
    await press("Show fewer");
    expect(rows()).toHaveLength(5);
  });

  it("says when a filter leaves nothing", async () => {
    world.server.chats = [chat(1)];
    await open();
    await userEvent.click(screen.getByRole("radio", { name: "In apps" }));
    screen.getByText("No chats in an app yet.");
  });

  it("opens a chat", async () => {
    six();
    await open();
    await press(/^Chat 2/);
    expect(location.search).toBe("?chat=c2");
  });

  it("deletes a private chat only after asking", async () => {
    world.server.chats = [chat(1), chat(2)];
    await open();
    await press("Delete “Chat 1”");
    await press("Cancel");
    expect(world.server.sent).toEqual([]);
    await press("Delete “Chat 1”");
    await press("Delete");
    await wait();
    expect(world.server.sent).toMatchObject([
      { method: "DELETE", path: "/chats/c1" },
    ]);
    expect(rows()).toEqual(["Chat 2"]);
    screen.getByText("Deleted “Chat 1”.");
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
    expect(document.activeElement?.textContent).toBe("Your chats");
  });

  it("takes a chat of an app off the list, with Undo", async () => {
    world.server.chats = [chat(1, { appId: "a1" }), chat(2)];
    await open();
    await press("Remove “Chat 1” from this list");
    await wait();
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(world.server.sent[0]).toMatchObject({
      method: "PATCH",
      body: { hidden: true, revision: 1 },
    });
    expect(rows()).toEqual(["Chat 2"]);
    expect(document.activeElement?.textContent).toBe("Your chats");
    await press("Undo");
    await wait();
    expect(world.server.sent[1]?.body).toEqual({ hidden: false, revision: 2 });
    expect(rows()).toEqual(["Chat 1", "Chat 2"]);
  });

  it("shows a start text to a person without chats", async () => {
    await open();
    screen.getByText("No chats yet. Write something above to start one.");
    expect(screen.queryByRole("radio")).toBeNull();
  });

  it("says when they are loading, and offers to try again", async () => {
    world.server.down = true;
    show(page(), me);
    screen.getByText("Loading…");
    await wait();
    screen.getByText("This did not load");
    world.server.down = false;
    world.server.chats = [chat(1)];
    await press("Try again");
    await wait();
    expect(rows()).toEqual(["Chat 1"]);
  });

  it("can be read offline, while sending waits", async () => {
    world.server.chats = [chat(1)];
    await open(world.cut());
    expect(rows()).toEqual(["Chat 1"]);
    expect(screen.queryByRole("button", { name: /Delete/ })).toBeNull();
    await userEvent.type(box(), "Later{Enter}");
    expect(world.server.sent).toEqual([]);
  });
});

describe("sending on the start page", () => {
  it("begins one chat and opens it, and makes up no answer", async () => {
    await open();
    await userEvent.type(box(), "Add a filter{Enter}{Enter}");
    await wait();
    expect(world.server.sent).toHaveLength(1);
    expect(world.server.sent[0]?.path).toBe("/chats");
    expect(location.search).toBe("?chat=c9");
    screen.getByText("Your message is saved. Nobody answers here yet.");
    expect(screen.queryByText("Asmodeus")).toBeNull();
  });
});

describe("the button New", () => {
  it("focuses the empty start page", async () => {
    await open();
    await act(async () => frame.go("/?new"));
    await wait();
    expect(document.activeElement).toBe(box());
    expect(location.search).toBe("");
  });
});
