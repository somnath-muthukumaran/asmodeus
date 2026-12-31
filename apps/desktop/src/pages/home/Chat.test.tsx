// @vitest-environment jsdom
import { screen, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { person, start } from "../../app/testserver.ts";
import { SessionContext } from "../../lib/session.ts";
import { run, show, wait } from "../../parts/harness.tsx";
import { startInBox } from "./focus.ts";
import { Home } from "./Home.tsx";
import { chat, made, message, today } from "./testing.ts";

const me = person(["developer"]);
let world = made();

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(today);
  start("/?chat=c1");
  world = made();
  world.server.chats = [chat(1, { appId: "a1", title: "Refunds" })];
  world.server.messages = [message(1), message(2)];
});
afterEach(() => {
  vi.useRealTimers();
});

async function open(session = world.session) {
  const view = show(
    <SessionContext value={session}>
      <Home />
    </SessionContext>,
    me,
  );
  await wait();
  return view;
}

const reply = () =>
  screen.getByRole<HTMLTextAreaElement>("textbox", {
    name: "Reply to Asmodeus",
  });
const press = (name: string | RegExp) =>
  userEvent.click(screen.getByRole("button", { name }));
describe("a chat", () => {
  it("leaves the focus with whoever is on a button already", () => {
    show(
      <main id="content">
        <h1 tabIndex={-1}>Refunds</h1>
        <textarea aria-label="Reply" />
        <button type="button">Green Apples</button>
      </main>,
      me,
    );
    const button = screen.getByRole("button", { name: "Green Apples" });
    button.focus();
    startInBox(screen.getByRole("main"));
    expect(document.activeElement).toBe(button);
    screen.getByRole("heading").focus();
    startInBox(screen.getByRole("main"));
    expect(document.activeElement).toBe(screen.getByRole("textbox"));
  });

  it("shows its path, its messages and the box to reply", async () => {
    await open();
    const path = screen.getByRole("navigation", { name: "Path" });
    expect(path.textContent).toBe("HomeGreen ApplesRefunds");
    screen.getByRole("heading", { level: 1, name: "Refunds" });
    screen.getByText("Message 1");
    screen.getByText("in Green Apples");
    expect(document.activeElement).toBe(reply());
    await press("New chat");
    await wait();
    expect(location.pathname + location.search).toBe("/");
  });

  it("formats an answer, and keeps what was typed as it is", async () => {
    const answer = message(2, { text: "It is **done**." });
    delete answer.personId;
    world.server.messages = [message(1, { text: "Keep **this**" }), answer];
    await open();
    screen.getByText("Keep **this**");
    expect(screen.getByText("done").tagName).toBe("STRONG");
  });

  it("sends a reply once", async () => {
    await open();
    await userEvent.type(reply(), "One more{Enter}{Enter}");
    await wait();
    expect(world.server.sent).toHaveLength(1);
    await run(() => void world.happened("message"));
    await wait(200);
    screen.getByText("One more");
  });

  it("changes the last own message", async () => {
    await open();
    await press("Edit");
    const field = screen.getByRole("textbox", { name: "Your message" });
    await userEvent.type(field, " again");
    await press("Save");
    expect(world.server.sent[0]).toMatchObject({
      method: "PATCH",
      path: "/messages/m2",
      body: { text: "Message 2 again" },
    });
  });

  it("can be renamed", async () => {
    await open();
    await press("Rename chat");
    const dialog = screen.getByRole("dialog", { name: "Rename this chat" });
    within(dialog).getByText(
      "The idea or ticket made from it keeps its own name.",
    );
    const name = within(dialog).getByRole("textbox", { name: "Name" });
    await userEvent.clear(name);
    await userEvent.type(name, "Payouts{Enter}");
    await wait();
    expect(world.server.sent[0]?.body).toEqual({
      title: "Payouts",
      revision: 1,
    });
    screen.getByRole("heading", { level: 1, name: "Payouts" });
  });

  it("of an app is taken off the list, and the start page follows", async () => {
    await open();
    await press("Remove “Refunds” from this list");
    await wait();
    expect(location.search).toBe("");
    expect(document.activeElement?.getAttribute("aria-label")).toBe(
      "What do you want to build, change or know?",
    );
    screen.getByRole("button", { name: "Undo" });
  });

  it("that is private is deleted after asking", async () => {
    world.server.chats = [chat(1, { title: "Refunds" })];
    await open();
    await press("Delete “Refunds”");
    await press("Delete");
    await wait();
    expect(world.server.chats).toEqual([]);
    expect(location.search).toBe("");
  });

  it.each([
    ["that is not there", () => []],
    ["of another person", () => [chat(1, { personId: "p2", title: "Secret" })]],
  ])("%s is not shown, with a way back", async (_, chats) => {
    world.server.chats = chats();
    await open();
    screen.getByText("This chat is not here");
    expect(screen.queryByText("Secret")).toBeNull();
    expect(screen.queryByText("Message 1")).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
    await press("Back to Home");
    expect(location.search).toBe("");
  });

  it("can be read offline, without changing it", async () => {
    await open(world.cut());
    screen.getByText("Message 1");
    screen.getByText("You see what was loaded last.");
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Rename chat" })).toBeNull();
  });
});
