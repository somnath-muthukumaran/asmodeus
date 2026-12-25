import { act, render, screen, waitFor } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { type ReactNode, useState } from "react";
import { describe, expect, it, vi } from "vitest";
import {
  Button,
  ConfirmDialog,
  Dialog,
  Menu,
  SidePanel,
  Toast,
  Tooltip,
} from "./index.ts";

/** Holds `open`, as a page would. */
function Open({
  children,
}: {
  children: (open: boolean, set: (open: boolean) => void) => ReactNode;
}) {
  const [open, set] = useState(false);
  return children(open, set);
}

const button = (name: string) => screen.getByRole("button", { name });
const items = [
  { label: "Rename", onSelect: () => {} },
  { label: "Copy", onSelect: () => {} },
  { label: "Delete", danger: true, onSelect: () => {} },
];

/** Radix gives the focus back one tick after it closes. */
const focusOn = (element: () => Element) =>
  waitFor(() => expect(element()).toHaveFocus());

describe.each([
  ["Dialog", Dialog],
  ["SidePanel", SidePanel],
])("%s", (_, Layer) => {
  it("keeps the focus, closes with Esc and gives the focus back", async () => {
    const user = userEvent.setup();
    render(
      <>
        <Open>
          {(open, set) => (
            <Layer
              open={open}
              onOpenChange={set}
              title="Details"
              trigger={<Button>Show</Button>}
              footer={<Button>Done</Button>}
            />
          )}
        </Open>
        <Button>Outside</Button>
      </>,
    );
    await user.tab();
    await user.keyboard("{Enter}");
    const dialog = screen.getByRole("dialog", { name: "Details" });
    for (let step = 0; step < 4; step++) {
      expect(dialog.contains(document.activeElement)).toBe(true);
      await user.tab();
    }
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    await focusOn(() => button("Show"));
  });

  it("starts on the content, not on the close button", async () => {
    render(
      <Layer
        open
        onOpenChange={() => {}}
        title="Details"
        footer={<Button>Done</Button>}
      />,
    );
    await focusOn(() => button("Done"));
  });

  it("gives the focus back when it has no trigger", async () => {
    const user = userEvent.setup();
    render(
      <Open>
        {(open, set) => (
          <>
            <Button onClick={() => set(true)}>Show</Button>
            <Layer open={open} onOpenChange={set} title="Details" />
          </>
        )}
      </Open>,
    );
    await user.tab();
    await user.keyboard(" ");
    await user.keyboard("{Escape}");
    await focusOn(() => button("Show"));
  });
});

describe("layers on top of each other", () => {
  it("closes a menu before the dialog it is in", async () => {
    const user = userEvent.setup();
    render(
      <Open>
        {(open, set) => (
          <Dialog
            open={open}
            onOpenChange={set}
            title="Details"
            trigger={<Button>Show</Button>}
          >
            <Menu trigger={<Button>More</Button>} items={items} />
          </Dialog>
        )}
      </Open>,
    );
    await user.click(button("Show"));
    button("More").focus();
    await user.keyboard("{Enter}");
    expect(screen.getByRole("menu")).toBeDefined();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("menu")).toBeNull();
    expect(screen.getByRole("dialog")).toBeDefined();
    await focusOn(() => button("More"));
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    await focusOn(() => button("Show"));
  });

  it("closes a dialog before the side panel under it", async () => {
    const user = userEvent.setup();
    render(
      <Open>
        {(panel, setPanel) => (
          <SidePanel
            open={panel}
            onOpenChange={setPanel}
            title="Panel"
            trigger={<Button>Show panel</Button>}
          >
            <Open>
              {(open, set) => (
                <Dialog
                  open={open}
                  onOpenChange={set}
                  title="On top"
                  trigger={<Button>Show dialog</Button>}
                />
              )}
            </Open>
          </SidePanel>
        )}
      </Open>,
    );
    await user.click(button("Show panel"));
    button("Show dialog").focus();
    await user.keyboard("{Enter}");
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog", { name: "On top" })).toBeNull();
    expect(screen.getByRole("dialog", { name: "Panel" })).toBeDefined();
    await focusOn(() => button("Show dialog"));
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    await focusOn(() => button("Show panel"));
  });

  it("closes a tooltip before the dialog", async () => {
    const user = userEvent.setup();
    render(
      <Dialog open onOpenChange={() => expect.fail()} title="Details">
        <Tooltip content="What it does">
          <Button>Act</Button>
        </Tooltip>
      </Dialog>,
    );
    act(() => button("Act").focus());
    expect(screen.getByRole("tooltip").textContent).toBe("What it does");
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("tooltip")).toBeNull();
    expect(screen.getByRole("dialog")).toBeDefined();
  });
});

describe("Menu", () => {
  it("opens with the keyboard, moves and gives the focus back", async () => {
    const user = userEvent.setup();
    const copy = vi.fn();
    render(
      <Menu
        trigger={<Button>More</Button>}
        items={[
          { label: "Rename", onSelect: () => {} },
          { label: "Copy", onSelect: copy },
          { label: "Delete", danger: true, onSelect: () => {} },
        ]}
      />,
    );
    const item = (name: string) => screen.getByRole("menuitem", { name });
    for (const key of ["{Enter}", " ", "{ArrowDown}"]) {
      button("More").focus();
      await user.keyboard(key);
      await focusOn(() => item("Rename"));
      await user.keyboard("{Escape}");
      await focusOn(() => button("More"));
    }
    await user.keyboard("{Enter}");
    await focusOn(() => item("Rename"));
    await user.keyboard("{End}");
    await focusOn(() => item("Delete"));
    await user.keyboard("{Home}");
    await focusOn(() => item("Rename"));
    await user.tab();
    expect(screen.getByRole("menu").contains(document.activeElement)).toBe(
      true,
    );
    await user.keyboard("{ArrowDown}");
    await focusOn(() => item("Copy"));
    await user.keyboard("{Enter}");
    expect(copy).toHaveBeenCalledOnce();
    expect(screen.queryByRole("menu")).toBeNull();
    await focusOn(() => button("More"));
  });

  it("gets the focus back after a dialog that an entry opened", async () => {
    const user = userEvent.setup();
    render(
      <Open>
        {(open, set) => (
          <>
            <Menu
              trigger={<Button>More</Button>}
              items={[{ label: "Rename", onSelect: () => set(true) }]}
            />
            <Dialog open={open} onOpenChange={set} title="Rename" />
          </>
        )}
      </Open>,
    );
    button("More").focus();
    await user.keyboard("{Enter}");
    await user.keyboard("{Enter}");
    const dialog = await screen.findByRole("dialog", { name: "Rename" });
    await waitFor(() =>
      expect(dialog.contains(document.activeElement)).toBe(true),
    );
    await user.keyboard("{Escape}");
    await focusOn(() => button("More"));
  });
});

describe("ConfirmDialog", () => {
  const ask = (onConfirm: () => void) => (
    <Open>
      {(open, set) => (
        <ConfirmDialog
          open={open}
          onOpenChange={set}
          title="Delete the draft?"
          description="The text is gone for good."
          confirmLabel="Delete"
          danger
          onConfirm={onConfirm}
          trigger={<Button>Throw away</Button>}
        />
      )}
    </Open>
  );

  it("says what happens and starts on Cancel", async () => {
    const user = userEvent.setup();
    const confirm = vi.fn();
    render(ask(confirm));
    await user.tab();
    await user.keyboard("{Enter}");
    const dialog = screen.getByRole("alertdialog", {
      name: "Delete the draft?",
    });
    expect(dialog).toHaveAccessibleDescription("The text is gone for good.");
    expect(button("Cancel")).toHaveFocus();
    await user.keyboard("{Enter}");
    await focusOn(() => button("Throw away"));
    await user.keyboard("{Enter}");
    await user.keyboard("{Escape}");
    await focusOn(() => button("Throw away"));
    expect(confirm).not.toHaveBeenCalled();
  });

  it("confirms with the keyboard and keeps the focus inside", async () => {
    const user = userEvent.setup();
    const confirm = vi.fn();
    render(ask(confirm));
    await user.tab();
    await user.keyboard("{Enter}");
    await user.tab();
    expect(button("Delete")).toHaveFocus();
    await user.tab();
    expect(button("Cancel")).toHaveFocus();
    await user.tab({ shift: true });
    await user.keyboard(" ");
    expect(confirm).toHaveBeenCalledOnce();
    expect(screen.queryByRole("alertdialog")).toBeNull();
    await focusOn(() => button("Throw away"));
  });
});

describe("Toast", () => {
  const wait = (ms: number) =>
    act(() => new Promise((done) => setTimeout(done, ms)));
  const undoButton = () => screen.queryByRole("button", { name: "Undo" });

  it("is reached with F8 and Tab and stays while it has the focus", async () => {
    const user = userEvent.setup();
    const undo = vi.fn();
    const close = vi.fn();
    render(
      <Toast message="Moved" onUndo={undo} onClose={close} duration={150} />,
    );
    await user.keyboard("{F8}");
    await user.tab();
    await user.tab();
    await waitFor(() => expect(undoButton()).toHaveFocus());
    await wait(300);
    expect(close).not.toHaveBeenCalled();
    await user.keyboard("{Enter}");
    expect(undo).toHaveBeenCalledOnce();
    expect(close).toHaveBeenCalledOnce();
  });

  it("stays while hovered and goes away afterwards", async () => {
    const user = userEvent.setup();
    const close = vi.fn();
    render(<Toast message="Moved" onClose={close} duration={150} />);
    const message = screen.getByText("Moved", { selector: "li *" });
    await user.hover(message);
    await wait(300);
    expect(close).not.toHaveBeenCalled();
    await user.unhover(message);
    await user.pointer({ target: document.body });
    await waitFor(() => expect(close).toHaveBeenCalledOnce());
  });
});
