import { fireEvent, render, screen } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import {
  Files,
  Message,
  MessageBox,
  type MessageBoxProps,
  TalkEvent,
  WishCard,
  type WishCardProps,
} from "./index.ts";

const button = (name: string) => screen.getByRole("button", { name });
const field = () =>
  screen.getByRole("textbox", { name: "Words" }) as HTMLTextAreaElement;

function Box({
  start = "",
  ...props
}: Partial<MessageBoxProps> & { start?: string }) {
  const [value, setValue] = useState(start);
  return (
    <MessageBox
      label="Words"
      value={value}
      onValueChange={setValue}
      onSend={() => {}}
      {...props}
    />
  );
}

describe("message box", () => {
  it("sends with Enter and makes a line with Shift and Enter", async () => {
    const send = vi.fn();
    render(<Box onSend={send} />);
    const user = userEvent.setup();
    await user.type(field(), "one{Shift>}{Enter}{/Shift}two");
    expect(field()).toHaveValue("one\ntwo");
    expect(send).not.toHaveBeenCalled();
    await user.keyboard("{Enter}");
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("never sends while an input method composes", () => {
    const send = vi.fn();
    render(<Box start="ni" onSend={send} />);
    fireEvent.keyDown(field(), { key: "Enter", isComposing: true });
    fireEvent.keyDown(field(), { key: "Enter", keyCode: 229 });
    expect(send).not.toHaveBeenCalled();
  });

  it("sends nothing when empty, and returns the focus after sending", async () => {
    const send = vi.fn();
    render(<Box onSend={send} />);
    const user = userEvent.setup();
    expect(button("Send")).toBeDisabled();
    await user.type(field(), "  {Enter}");
    expect(send).not.toHaveBeenCalled();
    await user.type(field(), "x");
    await user.click(button("Send"));
    expect(send).toHaveBeenCalledTimes(1);
    expect(field()).toHaveFocus();
  });

  it("shows Stop while busy and does not send", async () => {
    const send = vi.fn();
    const stop = vi.fn();
    render(<Box start="x" busy onSend={send} onStop={stop} />);
    const user = userEvent.setup();
    expect(screen.queryByRole("button", { name: "Send" })).toBeNull();
    await user.type(field(), "{Enter}");
    expect(send).not.toHaveBeenCalled();
    await user.click(button("Stop"));
    expect(stop).toHaveBeenCalled();
    expect(field()).toHaveFocus();
  });

  it("offers Stop beside something at work until a message is written", async () => {
    const send = vi.fn();
    const stop = vi.fn();
    render(<Box onSend={send} onStop={stop} />);
    const user = userEvent.setup();
    expect(screen.queryByRole("button", { name: "Send" })).toBeNull();
    await user.click(button("Stop"));
    expect(stop).toHaveBeenCalledTimes(1);
    await user.type(field(), "Use blue");
    expect(screen.queryByRole("button", { name: "Stop" })).toBeNull();
    await user.click(button("Send"));
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("keeps the text offline and says that sending waits", async () => {
    const send = vi.fn();
    render(<Box offline onSend={send} />);
    await userEvent.type(field(), "later{Enter}");
    expect(send).not.toHaveBeenCalled();
    expect(field()).toHaveValue("later");
    expect(screen.getByRole("status").textContent).toContain("sending waits");
    expect(button("Send")).toBeDisabled();
  });

  it("says an error", () => {
    render(<Box error="Not taken." />);
    expect(screen.getByRole("alert").textContent).toBe("Not taken.");
  });

  it("changes the mode with Shift+Tab, and says so", async () => {
    const next = vi.fn();
    render(<Box onShiftTab={next} said="Mode: Plan only" />);
    await userEvent.type(field(), "{Shift>}{Tab}{/Shift}");
    expect(next).toHaveBeenCalledTimes(1);
    expect(field()).toHaveFocus();
    expect(screen.getByText("Mode: Plan only").role).toBe("status");
  });

  it("says what is being done while busy", () => {
    render(<Box busy busyText="Reading the code" />);
    screen.getByText("Reading the code");
  });

  it("takes a link, and says what is wrong with one", async () => {
    const link = vi.fn(async (text: string) =>
      text === "bad" ? "This is not a link." : undefined,
    );
    render(<Box onFiles={() => {}} onLink={link} />);
    await userEvent.click(button("Attach"));
    const input = screen.getByRole("textbox", { name: "Link" });
    await userEvent.type(input, "bad{Enter}");
    screen.getByText("This is not a link.");
    await userEvent.clear(input);
    await userEvent.type(input, "figma.com{Enter}");
    expect(screen.queryByRole("textbox", { name: "Link" })).toBeNull();
    expect(link).toHaveBeenLastCalledWith("figma.com");
  });

  it("says why a file failed, sends it again, and does not send without it", async () => {
    const again = vi.fn();
    render(
      <Box
        value="Look at this"
        attachments={[
          {
            id: "b",
            name: "b.txt",
            state: "failed",
            error: "The disk is full.",
            retry: true,
          },
        ]}
        onRetry={again}
      />,
    );
    screen.getByText("The disk is full.");
    expect(button("Send").hasAttribute("disabled")).toBe(true);
    await userEvent.click(button("Try again: b.txt"));
    expect(again).toHaveBeenCalledWith("b");
  });

  it("takes files by button, paste and drop", async () => {
    const files = vi.fn();
    const { container } = render(<Box onFiles={files} />);
    const file = new File(["a"], "a.txt");
    const picker = container.querySelector("input[type=file]") as HTMLElement;
    await userEvent.upload(picker, file);
    const data = { files: [file], types: ["Files"] };
    expect(fireEvent.paste(field(), { clipboardData: data })).toBe(false);
    expect(fireEvent.drop(field(), { dataTransfer: data })).toBe(false);
    expect(files.mock.calls).toEqual([[[file]], [[file]], [[file]]]);
    // Pasted words are left to the field.
    expect(fireEvent.paste(field(), { clipboardData: { files: [] } })).toBe(
      true,
    );
  });

  it("names the state of a file, and removes it with the keyboard", async () => {
    const remove = vi.fn();
    render(
      <Box
        onRemove={remove}
        attachments={[
          { id: "a", name: "a.txt", state: "uploading" },
          { id: "b", name: "b.txt", state: "failed" },
        ]}
      />,
    );
    screen.getByText("Uploading");
    screen.getByText("Upload failed");
    expect(button("Send")).toBeDisabled();
    button("Remove b.txt").focus();
    await userEvent.keyboard("{Enter}");
    expect(remove).toHaveBeenCalledWith("b");
    expect(field()).toHaveFocus();
  });

  it("holds 500 files", () => {
    const start = performance.now();
    render(
      <Box
        attachments={Array.from({ length: 500 }, (_, n) => ({
          id: `${n}`,
          name: `${n}.txt`,
        }))}
      />,
    );
    expect(performance.now() - start).toBeLessThan(3000);
    expect(screen.getAllByRole("listitem")).toHaveLength(500);
  });
});

describe("messages", () => {
  it("names who wrote and says the state", async () => {
    const retry = vi.fn();
    render(
      <>
        <Message
          from="person"
          name="Ada"
          time="9:00"
          state="failed"
          onRetry={retry}
        >
          Hi
        </Message>
        <Message from="app" name="Kitchen" state="writing" />
        <TalkEvent time="9:01">Photo added</TalkEvent>
      </>,
    );
    screen.getByRole("article", { name: "Ada, 9:00" });
    expect(screen.getByRole("alert").textContent).toBe("Not sent");
    expect(screen.getByRole("status").textContent).toBe("Writing");
    screen.getByText("Photo added · 9:01");
    await userEvent.click(button("Try again"));
    expect(retry).toHaveBeenCalled();
  });
});

describe("wish card", () => {
  const press = vi.fn();
  const wish: WishCardProps = {
    kind: "New dish",
    title: "Soup",
    text: "From pumpkins.",
    yes: { label: "Cook", after: "Begins now.", onPress: press },
    others: [{ label: "Snack", after: "One plate.", onPress: () => {} }],
  };

  it("is chosen with the keyboard, money left out", async () => {
    const far = vi.fn();
    render(
      <WishCard
        {...wish}
        howFar={{
          options: [
            { value: "a", label: "All" },
            { value: "b", label: "Some" },
          ],
          value: "a",
          onValueChange: far,
        }}
      />,
    );
    const user = userEvent.setup();
    await user.tab();
    await user.keyboard("{ArrowRight>}");
    fireEvent.keyUp(document.activeElement as Element, { key: "ArrowRight" });
    await user.tab();
    expect(button("Cook")).toHaveFocus();
    expect(button("Cook")).toHaveAccessibleDescription("Begins now.");
    await user.keyboard("{Enter}");
    expect(press).toHaveBeenCalled();
    screen.getByRole("radiogroup", { name: "How far?" });
    expect(
      screen.getByRole("article", { name: "Soup" }).textContent,
    ).not.toMatch(/€/);
  });

  it("takes no choice when busy from somewhere else", async () => {
    const chosen = vi.fn();
    render(
      <WishCard
        {...wish}
        yes={{ label: "Cook", after: "Now.", onPress: chosen }}
        others={[{ label: "Snack", after: "A plate.", onPress: chosen }]}
        state="busy"
        workingWord="Cooking"
      />,
    );
    const user = userEvent.setup();
    for (const name of ["Cook", "Snack"]) {
      expect(button(name)).toBeDisabled();
      await user.click(button(name));
      button(name).focus();
      await user.keyboard("{Enter}");
    }
    expect(screen.getByRole("status").textContent).toBe("Cooking");
    expect(chosen).not.toHaveBeenCalled();
  });

  it("has small choices, and is open without a yes", async () => {
    const throwAway = vi.fn();
    render(
      <WishCard
        {...wish}
        yes={undefined}
        more={[{ label: "Throw it away", onPress: throwAway }]}
      />,
    );
    expect(screen.queryByRole("button", { name: "Cook" })).toBeNull();
    button("Snack");
    await userEvent.setup().click(button("Throw it away"));
    expect(throwAway).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["started", "Started"],
    ["thrown", "Thrown away"],
  ] as const)("says in words that it is %s", (state, word) => {
    render(<WishCard {...wish} state={state} stateText="Now." />);
    expect(screen.getByRole("status").textContent).toBe(`${word}Now.`);
    expect(screen.queryByRole("button", { name: "Cook" })).toBeNull();
  });
});

describe("files", () => {
  const one = { id: "a", name: "a.pdf", kind: "file" as const, forAgent: true };

  it("only shows them when the person may only look", () => {
    render(<Files files={[one]} />);
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
    const reads = screen.getByRole("switch", { name: "Agent reads a.pdf" });
    fireEvent.click(reads);
    expect(reads.getAttribute("aria-checked")).toBe("true");
  });

  it("takes nothing without a connection, and does not open a dropped file", () => {
    const take = vi.fn();
    render(<Files files={[one]} onFiles={take} onRemove={take} offline />);
    const area = screen.getByRole("region", { name: "Files" });
    const files = [new File(["x"], "b.pdf")];
    const opened = fireEvent.drop(area, {
      dataTransfer: { files, types: ["Files"] },
    });
    expect(opened).toBe(false);
    expect(button("Remove a.pdf")).toBeDisabled();
    expect(take).not.toHaveBeenCalled();
    expect(screen.getByRole("status").textContent).toContain("back");
  });
});
