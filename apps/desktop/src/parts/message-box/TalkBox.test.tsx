// @vitest-environment jsdom
import { fireEvent, screen } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../../app/api.ts";
import { start } from "../../app/testserver.ts";
import { type Session, SessionContext } from "../../lib/session.ts";
import { frame, run, show, wait } from "../harness.tsx";
import { TalkBox, type TalkBoxProps } from "./TalkBox.tsx";
import { made, me } from "./testing.ts";

let world = made();
const sent = vi.fn<TalkBoxProps["onSend"]>();

beforeEach(() => {
  start("/");
  world = made();
  sent.mockReset().mockResolvedValue({});
});
afterEach(() => {
  vi.restoreAllMocks();
});

async function open(
  part: Partial<TalkBoxProps> = {},
  session: Session = world.session,
  who = me,
) {
  const view = show(
    <SessionContext value={session}>
      <TalkBox
        place="home"
        label="Message"
        attachTo={{ kind: "person", id: "p1" }}
        onSend={sent}
        {...part}
      />
    </SessionContext>,
    who,
  );
  await wait();
  return view;
}

const field = () => screen.getByRole<HTMLTextAreaElement>("textbox");
const button = (name: string | RegExp) =>
  screen.getByRole<HTMLButtonElement>("button", { name });
const user = () => userEvent.setup();
const pick = async (name: string | RegExp, option: string | RegExp) => {
  await user().click(button(name));
  await user().click(screen.getByRole("button", { name: option }));
};

describe("sending", () => {
  it("is empty at first and cannot send", async () => {
    await open();
    expect(field().value).toBe("");
    expect(button("Send").disabled).toBe(true);
  });

  it("sends the mode, and no model by default, then clears", async () => {
    await open();
    await user().type(field(), "  Add refunds {Enter}");
    await wait();
    expect(sent).toHaveBeenCalledExactlyOnceWith({
      text: "Add refunds",
      way: { mode: "ask_first" },
      attachmentIds: [],
    });
    expect(field().value).toBe("");
    expect(localStorage.length).toBe(0);
  });

  it("keeps text and way after closing", async () => {
    const view = await open();
    await user().type(field(), "Half a thought");
    await user().keyboard("{Shift>}{Tab}{/Shift}");
    view.unmount();
    await open();
    expect(field().value).toBe("Half a thought");
    expect(button("Plan only")).toBeDefined();
  });

  it("is not sent twice, also after leaving and coming back", async () => {
    let answer = (_: unknown) => {};
    sent.mockReturnValue(new Promise((done) => (answer = done)));
    const view = await open();
    await user().type(field(), "Once{Enter}{Enter}");
    expect(screen.getByText("Sending…")).toBeDefined();
    expect(button("Send").disabled).toBe(true);
    view.unmount();
    await open();
    await user().type(field(), "{Enter}");
    expect(sent).toHaveBeenCalledTimes(1);
    answer({});
    await wait();
    expect(field().value).toBe("");
  });

  it("keeps what was written while it was on its way", async () => {
    let answer = (_: unknown) => {};
    sent.mockReturnValue(new Promise((done) => (answer = done)));
    await open();
    await user().type(field(), "One{Enter}");
    await user().type(field(), " two");
    answer({});
    await wait();
    expect(field().value).toBe("One two");
  });

  it("keeps the text and says why when it fails", async () => {
    sent.mockRejectedValue(new ApiError("not_allowed", "You may not."));
    await open();
    await user().type(field(), "Please{Enter}");
    await wait();
    expect(screen.getByRole("alert").textContent).toBe("You may not.");
    expect(field().value).toBe("Please");
  });

  it("waits while there is no connection", async () => {
    await open({}, world.cut());
    await user().type(field(), "Later{Enter}");
    expect(sent).not.toHaveBeenCalled();
    expect(button("Send").disabled).toBe(true);
    expect(screen.getByText(/sending waits/)).toBeDefined();
    expect(field().value).toBe("Later");
  });

  it("says when the draft could not be kept", async () => {
    await open();
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("full");
    });
    await user().type(field(), "x");
    expect(screen.getByText("Not saved.")).toBeDefined();
  });

  it("shows what the agent does, and Stop returns the focus", async () => {
    const onStop = vi.fn();
    await open({ working: { text: "Reading the code", onStop } });
    expect(screen.getByText("Reading the code")).toBeDefined();
    await user().click(button("Stop"));
    expect(onStop).toHaveBeenCalled();
    expect(document.activeElement).toBe(field());
  });
});

describe("after closing the app", () => {
  it("does not send again what the outbox still has", async () => {
    const stuck = made(new Promise(() => {}));
    const view = await open(
      {
        onSend: ({ text }) =>
          stuck.session.outbox.command("/chats/c1/messages", { text }, "It"),
      },
      stuck.session,
    );
    await user().type(field(), "Once{Enter}");
    view.unmount();
    stuck.session.outbox.end();

    let answer = () => {};
    const next = made(new Promise<void>((done) => (answer = done)));
    await open({}, next.session);
    expect(screen.getByText("Sending…")).toBeDefined();
    expect(field().value).toBe("Once");
    await user().type(field(), "{Enter}");
    expect(sent).not.toHaveBeenCalled();
    await run(answer);
    await wait();
    expect(screen.queryByText("Sending…")).toBeNull();
    expect(field().value).toBe("");
    expect(localStorage.length).toBe(0);
  });

  it("keeps the text when the server says no after the restart", async () => {
    const stuck = made(new Promise(() => {}));
    const view = await open(
      {
        onSend: ({ text }) =>
          stuck.session.outbox.command("/chats/c1/messages", { text }, "It"),
      },
      stuck.session,
    );
    await user().type(field(), "Too long{Enter}");
    view.unmount();
    stuck.session.outbox.end();

    let answer = () => {};
    const next = made(new Promise<void>((done) => (answer = done)));
    next.server.no = new ApiError("invalid", "This is too long.");
    await open({}, next.session);
    await run(answer);
    await wait();
    expect(screen.getByRole("alert").textContent).toMatch(/was not sent/);
    expect(field().value).toBe("Too long");
    await user().type(field(), "{Enter}");
    expect(sent).toHaveBeenCalledTimes(1);
  });
});

describe("options", () => {
  it("stay chosen after sending", async () => {
    await open();
    await user().click(field());
    await user().keyboard("{Shift>}{Tab}{/Shift}Go{Enter}");
    await wait();
    expect(field().value).toBe("");
    expect(button("Plan only")).toBeDefined();
    await user().type(field(), "More{Enter}");
    expect(sent.mock.calls[1]?.[0].way).toEqual({ mode: "plan_only" });
  });

  it("stay closed and show what differs", async () => {
    await open();
    expect(screen.queryByRole("button", { name: /^Mode:/ })).toBeNull();
    await user().click(button("Options"));
    await pick("Mode: Ask first", /^Plan only/);
    await pick("Model: Set by the app", /^big-1/);
    await user().click(button("Options"));
    expect(button("Plan only · big-1").getAttribute("aria-expanded")).toBe(
      "false",
    );
    await user().type(field(), "Go{Enter}");
    expect(sent.mock.calls[0]?.[0].way).toEqual({
      mode: "plan_only",
      tool: "claude",
      model: "big-1",
    });
  });

  it("list each model once, a used-up tool, and a tool to connect", async () => {
    await open();
    await user().click(button("Options"));
    await user().click(button(/^Model/));
    expect(screen.getAllByRole("button", { name: /^big-1/ })).toHaveLength(1);
    expect(button(/^other-1 .*The limit is reached/)).toBeDefined();
    await user().click(
      button("Connect OpenCode Not signed in on this computer"),
    );
    expect(frame.address).toBe("/settings/your-providers");
  });

  it("offer an effort only for a model that has one", async () => {
    await open();
    await user().click(button("Options"));
    expect(screen.queryByRole("button", { name: /^Effort/ })).toBeNull();
    await pick(/^Model/, /^small-1/);
    expect(screen.queryByRole("button", { name: /^Effort/ })).toBeNull();
    await pick(/^Model/, /^big-1/);
    await pick("Effort: Set by the app", "High");
    expect(button("Effort: High")).toBeDefined();
    // The other model knows only Low.
    await pick(/^Model/, /^other-1/);
    expect(button("Effort: Set by the app")).toBeDefined();
  });

  it("fall back when the kept model or tool is gone", async () => {
    localStorage.setItem(
      "asmodeus.draft.p1.home",
      JSON.stringify({
        text: "Hi",
        way: { tool: "claude", model: "old-1", effort: "high" },
      }),
    );
    await open();
    await user().click(button("Options"));
    expect(button("Model: Set by the app")).toBeDefined();
    await user().type(field(), "{Enter}");
    expect(sent.mock.calls[0]?.[0].way).toEqual({ mode: "ask_first" });
  });

  it("have no Auto outside an app, and say why", async () => {
    await open({ loose: true });
    await user().click(button("Options"));
    expect(button("Model: The tool's default")).toBeDefined();
    await user().click(button(/^Mode:/));
    expect(screen.queryByRole("button", { name: /^Auto/ })).toBeNull();
    expect(screen.getByText(/Auto works only inside an app/)).toBeDefined();
  });

  it("change the mode with Shift+Tab, and say it", async () => {
    await open();
    await user().click(field());
    await user().keyboard("{Shift>}{Tab}{/Shift}");
    expect(screen.getByText("Mode: Plan only")).toBeDefined();
    await user().keyboard("{Shift>}{Tab}{Tab}{/Shift}");
    expect(screen.getByText("Mode: Ask first")).toBeDefined();
    expect(document.activeElement).toBe(field());
    expect(localStorage.length).toBe(0);
  });
});

describe("files", () => {
  const add = async (name: string) => {
    const picker = document.querySelector('input[type="file"]') as HTMLElement;
    fireEvent.change(picker, { target: { files: [new File(["x"], name)] } });
    await wait();
  };

  it("can be sent without words, and are gone afterwards", async () => {
    await open({
      onSend: async (message) => {
        await sent(message);
        world.server.files = [];
      },
    });
    await add("a.pdf");
    await user().click(button("Send"));
    await wait();
    expect(sent.mock.calls[0]?.[0]).toMatchObject({
      text: "",
      attachmentIds: ["f-a.pdf"],
    });
    expect(screen.queryByText("a.pdf")).toBeNull();
  });

  it("stay with their own box, also after closing", async () => {
    const view = await open();
    await user().type(field(), "Home text");
    await add("a.pdf");
    view.unmount();
    const chat = await open({ place: "chat/c1" });
    expect(screen.queryByText("a.pdf")).toBeNull();
    await user().type(field(), "Reply{Enter}");
    await wait();
    expect(sent.mock.calls[0]?.[0].attachmentIds).toEqual([]);
    chat.unmount();
    await open();
    expect(field().value).toBe("Home text");
    expect(screen.getByText("a.pdf")).toBeDefined();
    await user().click(button("Send"));
    await wait();
    expect(sent.mock.calls[1]?.[0].attachmentIds).toEqual(["f-a.pdf"]);
  });

  it("can be a link", async () => {
    await open();
    await user().click(button("Attach"));
    await user().type(
      screen.getByRole("textbox", { name: "Link" }),
      "example.test/plan",
    );
    await user().click(button("Add link"));
    await wait();
    expect(screen.getByText("example.test/plan")).toBeDefined();
    await user().click(button("Send"));
    await wait();
    expect(sent.mock.calls[0]?.[0].attachmentIds).toEqual([
      "f-example.test/plan",
    ]);
  });

  it("block sending while they upload", async () => {
    world.session.api.upload = () => new Promise(() => {});
    await open();
    await user().type(field(), "Wait");
    await add("a.pdf");
    expect(screen.getByText("Uploading")).toBeDefined();
    expect(button("Send").disabled).toBe(true);
  });

  it("say why one failed, block sending, and try again or remove", async () => {
    world.server.uploadFails = true;
    await open();
    await user().type(field(), "See");
    await add("a.pdf");
    expect(screen.getByText("This file is empty.")).toBeDefined();
    expect(button("Send").disabled).toBe(true);
    world.server.uploadFails = false;
    await user().click(button("Try again: a.pdf"));
    await wait();
    expect(screen.queryByText("This file is empty.")).toBeNull();
    expect(button("Send").disabled).toBe(false);
    world.server.uploadFails = true;
    await add("b.pdf");
    await user().click(button("Remove b.pdf"));
    expect(screen.queryByText("b.pdf")).toBeNull();
    expect(button("Send").disabled).toBe(false);
  });

  it("of an item are not shown or sent with the message", async () => {
    world.server.files = [world.file("old.pdf")];
    await open({ attachTo: { kind: "ticket", id: "t1" } });
    expect(screen.queryByText("old.pdf")).toBeNull();
    await add("new.pdf");
    expect(screen.getByText("new.pdf")).toBeDefined();
    await user().type(field(), "Look{Enter}");
    await wait();
    expect(sent.mock.calls[0]?.[0].attachmentIds).toEqual([]);
    expect(screen.queryByText("new.pdf")).toBeNull();
  });
});
