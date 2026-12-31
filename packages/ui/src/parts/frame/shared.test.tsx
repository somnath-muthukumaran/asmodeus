import { render, screen, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import {
  Avatar,
  Beside,
  BesideBlock,
  BesideRow,
  Button,
  ConfirmDialog,
  Figures,
  NotSaved,
  PickMenu,
  SaveBar,
  TextList,
  ViewMenu,
} from "../../index.ts";

const button = (name: string | RegExp) => screen.getByRole("button", { name });

describe("ConfirmDialog that stays", () => {
  const dialog = (props: {
    onConfirm: () => void;
    busy?: boolean;
    error?: string;
    onOpenChange?: () => void;
  }) => (
    <ConfirmDialog
      open
      stays
      title="Delete the bed?"
      description="The plants go with it."
      confirmLabel="Delete"
      onOpenChange={() => {}}
      {...props}
    />
  );

  it("starts on Cancel and leaves the closing to its owner", async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    const onOpenChange = vi.fn();
    render(dialog({ onConfirm, onOpenChange }));
    expect(button("Cancel")).toHaveFocus();
    await user.click(button("Delete"));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it("takes no second yes and no way out while busy", async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    const onOpenChange = vi.fn();
    render(dialog({ onConfirm, onOpenChange, busy: true }));
    await user.click(button("Delete"));
    await user.keyboard("{Escape}");
    expect(onConfirm).not.toHaveBeenCalled();
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(button("Delete").getAttribute("aria-busy")).toBe("true");
    expect(button("Cancel")).toHaveProperty("disabled", true);
  });

  it("says why it did not work", () => {
    render(dialog({ onConfirm: () => {}, error: "The disk is full." }));
    expect(screen.getByRole("alert").textContent).toBe("The disk is full.");
  });
});

describe("ViewMenu with filters", () => {
  it("shows counts, clears all and has a switch at the bottom", async () => {
    const user = userEvent.setup();
    const onCheckedChange = vi.fn();
    const onClear = vi.fn();
    const onTechnical = vi.fn();
    render(
      <ViewMenu
        onClear={onClear}
        toggle={{
          label: "Technical details",
          note: "remembered for you",
          checked: false,
          onCheckedChange: onTechnical,
        }}
        groups={[
          {
            kind: "onOff",
            heading: "State",
            options: [
              { label: "Blocked", checked: false, count: 3, onCheckedChange },
            ],
          },
        ]}
      />,
    );
    await user.tab();
    await user.keyboard("{Enter}");
    const blocked = screen.getByRole("menuitemcheckbox", { name: "Blocked 3" });
    await user.click(blocked);
    expect(onCheckedChange).toHaveBeenCalledWith(true);
    await user.click(screen.getByRole("menuitem", { name: "Clear filters" }));
    expect(onClear).toHaveBeenCalledTimes(1);
    await user.click(
      screen.getByRole("menuitemcheckbox", { name: /Technical details/ }),
    );
    expect(onTechnical).toHaveBeenCalledWith(true);
    // Still open.
    screen.getByRole("menu");
  });

  it("has no clear entry while no filter is set", async () => {
    const user = userEvent.setup();
    render(<ViewMenu groups={[]} />);
    await user.click(button("View"));
    expect(screen.queryByRole("menuitem")).toBeNull();
  });
});

describe("PickMenu", () => {
  const names = ["Ada", "Ben", "Cleo", "Dan", "Eve", "Fay", "Gus", "Hal"];
  const pick = (count: number, onPick = vi.fn()) => {
    render(
      <PickMenu
        trigger={<Button>Owner Ada</Button>}
        title="Owner of the bed"
        value="Ada"
        onPick={onPick}
        filterLabel="Find a person"
        options={names.slice(0, count).map((n) => ({
          value: n,
          label: n,
          start: <Avatar name={n} />,
        }))}
      />,
    );
    return onPick;
  };

  it("works by keyboard and gives the focus back", async () => {
    const user = userEvent.setup();
    const onPick = pick(3);
    await user.tab();
    await user.keyboard("{Enter}");
    const box = screen.getByRole("dialog", { name: "Owner of the bed" });
    expect(within(box).queryByRole("searchbox")).toBeNull();
    expect(button("Ada")).toHaveFocus();
    await user.keyboard("{ArrowDown}{Enter}");
    expect(onPick).toHaveBeenCalledWith("Ben");
    expect(screen.queryByRole("dialog")).toBeNull();
    await vi.waitFor(() => expect(button("Owner Ada")).toHaveFocus());
  });

  it("filters a list of more than seven", async () => {
    const user = userEvent.setup();
    pick(8);
    await user.click(button("Owner Ada"));
    const field = screen.getByRole("searchbox", { name: "Find a person" });
    expect(field).toHaveFocus();
    await user.type(field, "cl");
    expect(screen.queryByRole("button", { name: /Ben/ })).toBeNull();
    button(/Cleo/);
    await user.type(field, "x");
    screen.getByText("Nothing matches.");
  });
});

describe("Beside and NotSaved", () => {
  it("names each block, and says when it is empty", async () => {
    const user = userEvent.setup();
    const onRetry = vi.fn();
    render(
      <Beside label="About the bed">
        <BesideBlock heading="People">
          <BesideRow title="Ada" end="Owner" />
        </BesideBlock>
        <BesideBlock heading="History" empty="Nothing has happened yet." />
        <NotSaved onRetry={onRetry} />
      </Beside>,
    );
    const aside = screen.getByRole("complementary", { name: "About the bed" });
    const people = within(aside).getByRole("region", { name: "People" });
    expect(within(people).getAllByRole("listitem")).toHaveLength(1);
    within(aside).getByText("Nothing has happened yet.");
    expect(screen.getByRole("alert").textContent).toBe("Not saved.Try again");
    await user.click(button("Try again"));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});

describe("SaveBar and Figures", () => {
  it("says what is not saved, and reads out why it cannot be", () => {
    const { rerender } = render(
      <SaveBar title="Unsaved changes to the pond" text="From tomorrow.">
        <Button>Save</Button>
      </SaveBar>,
    );
    const bar = screen.getByRole("region", { name: "Unsaved changes" });
    expect(within(bar).getByText("From tomorrow.")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    rerender(
      <SaveBar title="Unsaved changes" text="No water." tone="bad">
        <Button>Save</Button>
      </SaveBar>,
    );
    expect(screen.getByRole("alert").textContent).toBe("No water.");
  });

  it("opens what a figure counts", async () => {
    const open = vi.fn();
    render(
      <Figures
        label="Garden"
        figures={[
          { value: "3", text: "beds", note: "They are dry", onClick: open },
        ]}
      />,
    );
    await userEvent.click(button("3 beds They are dry"));
    expect(open).toHaveBeenCalledOnce();
  });

  it("reads a figure together with what it counts", () => {
    render(<Figures label="Garden" figures={[{ value: "9", text: "beds" }]} />);
    expect(
      within(screen.getByRole("list", { name: "Garden" })).getByRole("listitem")
        .textContent,
    ).toBe("9 beds");
  });
});

describe("TextList", () => {
  function Dry() {
    const [names, setNames] = useState(["fern"]);
    return (
      <TextList
        heading="Never water"
        lines={[
          { text: "cactus", fixed: "Always" },
          ...names.map((text) => ({ text })),
        ]}
        emptyText="Nothing"
        addLabel="Add a plant"
        onAdd={(name) => {
          if (name === "rose") return "A rose needs water.";
          setNames([...names, name]);
          return undefined;
        }}
        onRemove={(name) => setNames(names.filter((one) => one !== name))}
      />
    );
  }

  it("adds with Enter, says why not, and keeps what is fixed", async () => {
    const user = userEvent.setup();
    render(<Dry />);
    const field = screen.getByRole("textbox", {
      name: "Add a plant: Never water",
    });
    await user.type(field, "rose{Enter}");
    screen.getByText("A rose needs water.");
    expect(field).toHaveValue("rose");
    await user.clear(field);
    await user.type(field, " aloe {Enter}");
    expect(field).toHaveValue("");
    expect(
      screen.getAllByRole("listitem").map((one) => one.textContent),
    ).toEqual(["cactusAlways", "fern", "aloe"]);
    expect(screen.queryByRole("button", { name: "Remove cactus" })).toBeNull();
    await user.click(button("Remove fern"));
    expect(screen.getByRole("region", { name: "Never water" })).toHaveFocus();
  });

  it("can only be read without a way to change it", () => {
    render(<TextList heading="Dry" lines={[]} emptyText="Nothing" />);
    screen.getByText("Nothing");
    expect(screen.queryByRole("textbox")).toBeNull();
  });
});
