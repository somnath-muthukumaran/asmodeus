// @vitest-environment jsdom
import { screen } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../app/api.ts";
import { start } from "../app/testserver.ts";
import { useParts } from "./context.ts";
import { frame, run, show, wait } from "./harness.tsx";

const button = (name: string) => screen.getByRole("button", { name });
const dialog = () => screen.queryByRole("alertdialog");
const message = (text: string) => screen.findAllByText(text);

function Ask({ run: work }: { run: () => void | Promise<void> }) {
  const { ask } = useParts();
  return (
    <button
      type="button"
      onClick={() =>
        ask({
          title: "Delete the bed?",
          text: "The plants go with it.",
          confirmLabel: "Delete",
          danger: true,
          run: work,
        })
      }
    >
      Open
    </button>
  );
}

/** A promise that the test ends. */
function held() {
  let end: (error?: unknown) => void = () => {};
  const promise = new Promise<void>((done, failed) => {
    end = (error) => (error ? failed(error) : done());
  });
  return { promise, end: (error?: unknown) => run(() => end(error)) };
}

beforeEach(() => start("/tickets"));

describe("asking before a big action", () => {
  it("says what happens, starts on Cancel and gives the focus back", async () => {
    const user = userEvent.setup();
    const work = vi.fn();
    show(<Ask run={work} />);
    await user.tab();
    await user.keyboard("{Enter}");
    screen.getByRole("alertdialog", { name: "Delete the bed?" });
    screen.getByText("The plants go with it.");
    expect(document.activeElement).toBe(button("Cancel"));
    await user.keyboard("{Enter}");
    await wait();
    expect(dialog()).toBeNull();
    expect(work).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(button("Open"));
  });

  it("stays open and busy while it runs, and runs once", async () => {
    const user = userEvent.setup();
    const slow = held();
    const work = vi.fn(() => slow.promise);
    show(<Ask run={work} />);
    await user.click(button("Open"));
    await user.tab();
    expect(document.activeElement).toBe(button("Delete"));
    await user.keyboard("{Enter}{Enter}");
    await user.click(button("Delete"));
    expect(work).toHaveBeenCalledTimes(1);
    expect(button("Delete").getAttribute("aria-busy")).toBe("true");
    await user.keyboard("{Escape}");
    expect(dialog()).not.toBeNull();
    await slow.end();
    await wait();
    expect(dialog()).toBeNull();
    expect(document.activeElement).toBe(button("Open"));
  });

  it("keeps the dialog with a plain sentence, to try again or cancel", async () => {
    const user = userEvent.setup();
    const work = vi
      .fn<() => Promise<void>>()
      .mockRejectedValueOnce(new ApiError("conflict", "Somebody was faster."))
      .mockRejectedValueOnce(new Error("ENOSPC at /x"))
      .mockResolvedValue(undefined);
    show(<Ask run={work} />);
    await user.click(button("Open"));
    await user.click(button("Delete"));
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Somebody was faster.",
    );
    await user.click(button("Delete"));
    await screen.findByText("That did not work.");
    expect(document.body.textContent).not.toContain("ENOSPC");
    await user.click(button("Delete"));
    await wait();
    expect(dialog()).toBeNull();
    expect(work).toHaveBeenCalledTimes(3);
    // A new question starts without the old sentence.
    await user.click(button("Open"));
    expect(screen.queryByRole("alert")).toBeNull();
    await user.click(button("Cancel"));
    expect(dialog()).toBeNull();
  });

  it("does not hold the person when the connection breaks after the yes", async () => {
    const user = userEvent.setup();
    const work = held();
    const { breaks } = show(<Ask run={() => work.promise} />);
    await user.click(button("Open"));
    await user.click(button("Delete"));
    breaks();
    await wait();
    expect(dialog()).toBeNull();
    await message("This is sent as soon as the connection is back.");
    await work.end(new ApiError("out_of_date", "The card is older."));
    await message("The card is older.");
  });

  it("keeps a question that was not answered when the connection breaks", async () => {
    const { breaks } = show(<Ask run={() => {}} />);
    await userEvent.setup().click(button("Open"));
    breaks();
    await wait();
    expect(dialog()).not.toBeNull();
  });

  it("takes the dialog away with the page, and still says what failed", async () => {
    const user = userEvent.setup();
    const slow = held();
    show(<Ask run={() => slow.promise} />);
    await user.click(button("Open"));
    await user.click(button("Delete"));
    await run(() => frame.go("/inbox"));
    expect(dialog()).toBeNull();
    await slow.end(new ApiError("conflict", "Somebody was faster."));
    await message("Somebody was faster.");
    expect(dialog()).toBeNull();
  });
});

describe("after a small action", () => {
  it("offers Undo, which runs once", async () => {
    const user = userEvent.setup();
    const undo = vi.fn();
    show(null);
    await run(() => frame.done("Moved.", undo));
    await message("Moved.");
    await user.dblClick(button("Undo"));
    await wait();
    expect(undo).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
  });

  it("shows the newest message only", async () => {
    const first = vi.fn();
    const second = vi.fn();
    show(null);
    await run(() => frame.done("First.", first));
    await run(() => frame.done("Second.", second));
    expect(screen.queryByText("First.")).toBeNull();
    await userEvent.click(button("Undo"));
    await wait();
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });

  it("is reached and undone by keyboard", async () => {
    const user = userEvent.setup();
    const undo = vi.fn();
    show(null);
    await run(() => frame.done("Moved.", undo));
    await user.keyboard("{F8}");
    await user.tab();
    await user.tab();
    expect(document.activeElement).toBe(button("Undo"));
    await user.keyboard("{Enter}");
    await wait();
    expect(undo).toHaveBeenCalledTimes(1);
  });

  it("says when an undo fails", async () => {
    show(null);
    await run(() =>
      frame.done("Moved.", () =>
        Promise.reject(new ApiError("conflict", "It has moved on.")),
      ),
    );
    await userEvent.click(button("Undo"));
    await message("Undo did not work. It has moved on.");
  });
});
