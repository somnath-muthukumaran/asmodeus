// @vitest-environment jsdom
import type { Message } from "@asmodeus/contracts";
import { fireEvent, screen } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../../app/api.ts";
import { start } from "../../app/testserver.ts";
import { type Session, SessionContext } from "../../lib/session.ts";
import { run, show, wait } from "../harness.tsx";
import { Talk, type TalkProps } from "./Talk.tsx";
import { made, me } from "./testing.ts";
import { useChat, useStartChat } from "./useChat.ts";

let world = made();
beforeEach(() => {
  start("/");
  world = made();
});

const said = (id: string, personId?: string, part: Partial<Message> = {}) =>
  ({
    id,
    revision: 1,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    chatId: "c1",
    ...(personId && { personId }),
    text: `Text ${id}`,
    ...part,
  }) as Message;

const talk = [
  said("1", "p1", { files: ["plan.pdf"] }),
  said("2"),
  said("3", "p1", { editedAt: new Date().toISOString() }),
  said("4"),
];

const open = (
  part: Partial<TalkProps> = {},
  session: Session = world.session,
) =>
  show(
    <SessionContext value={session}>
      <Talk messages={talk} {...part} />
    </SessionContext>,
    me,
  );

const user = () => userEvent.setup();
const button = (name: string) =>
  screen.getByRole<HTMLButtonElement>("button", { name });

describe("Talk", () => {
  it("names who wrote, and says what was changed and attached", () => {
    open();
    const all = screen.getAllByRole("article").map((a) => a.textContent);
    expect(all[0]).toMatch(/^Youjust now.*plan\.pdf/);
    expect(all[1]).toMatch(/^Asmodeus/);
    expect(all[2]).toContain("edited");
  });

  it("copies any message", async () => {
    const actor = user();
    open();
    const write = vi.spyOn(navigator.clipboard, "writeText");
    await actor.click(
      screen.getAllByRole("button", { name: "Copy" })[1] as HTMLElement,
    );
    expect(write).toHaveBeenCalledWith("Text 2");
    // Copying ends a moment after the click.
    await screen.findByText("Copied.");
    write.mockRejectedValue(new Error("no"));
    await actor.click(
      screen.getAllByRole("button", { name: "Copy" })[0] as HTMLElement,
    );
    await screen.findByText(/Could not copy/);
  });

  it("changes only the own last message, and not offline", () => {
    const view = open({ onEdit: async () => {} });
    expect(screen.getAllByRole("button", { name: "Edit" })).toHaveLength(1);
    expect(screen.getAllByRole("article")[2]?.textContent).toContain("Edit");
    view.unmount();
    open({ onEdit: async () => {} }, world.cut());
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
  });

  it("cancels with Escape and returns the focus", async () => {
    open({ onEdit: async () => {} });
    await user().click(button("Edit"));
    await user().keyboard("{Escape}");
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(document.activeElement).toBe(button("Edit"));
  });

  it("saves new words, but no empty ones", async () => {
    const onEdit = vi.fn(async () => {});
    open({ onEdit });
    await user().click(button("Edit"));
    await user().clear(screen.getByRole("textbox"));
    expect(button("Save").disabled).toBe(true);
    await user().type(screen.getByRole("textbox"), "Better");
    await user().click(button("Save"));
    expect(onEdit).toHaveBeenCalledWith(talk[2], "Better");
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("keeps the typed text after a conflict, and saves over it", async () => {
    const saved = said("3", "p1", { revision: 2 });
    const onEdit = vi
      .fn<NonNullable<TalkProps["onEdit"]>>()
      .mockRejectedValueOnce(
        new ApiError("conflict", "Somebody saved in between.", saved),
      )
      .mockResolvedValue({});
    open({ onEdit });
    await user().click(button("Edit"));
    await user().type(screen.getByRole("textbox"), " more");
    await user().click(button("Save"));
    expect(screen.getByRole("alert").textContent).toContain("in between");
    expect(screen.getByRole<HTMLTextAreaElement>("textbox").value).toBe(
      "Text 3 more",
    );
    await user().click(button("Save"));
    expect(onEdit).toHaveBeenLastCalledWith(saved, "Text 3 more");
  });

  it("follows new messages only when at the end", async () => {
    let add = (_: Message) => {};
    function Growing() {
      const [messages, setMessages] = useState(talk);
      add = (one) => setMessages((all) => [...all, one]);
      return <Talk messages={messages} />;
    }
    show(
      <SessionContext value={world.session}>
        <Growing />
      </SessionContext>,
      me,
    );
    const list = screen.getAllByRole("article")[0]?.parentElement
      ?.parentElement as HTMLElement;
    Object.defineProperty(list, "scrollHeight", { get: () => 500 });
    Object.defineProperty(list, "clientHeight", { get: () => 100 });
    list.scrollTop = 0;
    fireEvent.scroll(list);
    await run(() => add(said("5")));
    expect(list.scrollTop).toBe(0);
    list.scrollTop = 390;
    fireEvent.scroll(list);
    await run(() => add(said("6")));
    expect(list.scrollTop).toBe(500);
  });
});

describe("useChat", () => {
  let chat: ReturnType<typeof useChat>;
  let begin: ReturnType<typeof useStartChat>;
  function Hook() {
    chat = useChat("c1");
    begin = useStartChat();
    return <output>{chat.messages?.length}</output>;
  }
  const load = async () => {
    world.server.answers["/chats/c1/messages"] = [said("1", "p1")];
    show(
      <SessionContext value={world.session}>
        <Hook />
      </SessionContext>,
      me,
    );
    await wait();
  };
  const way = { mode: "ask_first" } as const;

  it("loads and follows the events", async () => {
    await load();
    expect(screen.getByRole("status").textContent).toBe("1");
    world.server.answers["/chats/c1/messages"] = talk;
    await run(() => void world.happened("message"));
    await wait(200);
    expect(screen.getByRole("status").textContent).toBe("4");
  });

  it("writes, changes and begins, each with what it needs", async () => {
    await load();
    await run(async () => {
      await chat.send({ text: "Hi", way, attachmentIds: [] });
      await chat.edit(said("1", "p1"), "Ho");
      await begin({ text: "", way, attachmentIds: ["f1"], appId: "a1" });
    });
    await wait();
    const [sent, edited, started] = world.server.asked;
    expect(sent).toMatchObject({ method: "POST", path: "/chats/c1/messages" });
    expect(sent?.body).toEqual({
      text: "Hi",
      way,
      commandId: expect.any(String),
    });
    expect(edited).toEqual({
      method: "PATCH",
      path: "/messages/1",
      body: { revision: 1, text: "Ho" },
    });
    expect(started?.body).toEqual({
      way,
      appId: "a1",
      attachmentIds: ["f1"],
      commandId: expect.any(String),
    });
  });
});
