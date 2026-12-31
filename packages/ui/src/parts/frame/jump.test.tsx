import { render, screen } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { JumpBox, type JumpBoxProps } from "../../index.ts";

const opened = vi.fn();
const scoped = vi.fn();
const row = (title: string, more = {}) => ({
  id: title,
  icon: "home" as const,
  title,
  onOpen: () => opened(title),
  ...more,
});

function Shed(more: Partial<JumpBoxProps>) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const [filter, setFilter] = useState("all");
  const [active, setActive] = useState(0);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Find
      </button>
      <JumpBox
        open={open}
        onOpenChange={setOpen}
        label="Find in the shed"
        value={value}
        onValueChange={setValue}
        scope={{ word: "Tool shed", hint: "All sheds", onClick: scoped }}
        filters={["all", "seeds", "tools"].map((one) => ({
          value: one,
          label: one,
        }))}
        filter={filter}
        onFilterChange={setFilter}
        sections={[
          { name: "Seeds", rows: [row("Peas"), row("Beans", { note: "S-2" })] },
          { name: "Tools", rows: [row("Spade", { stays: true })] },
        ]}
        active={active}
        onActiveChange={setActive}
        foot="3 results"
        {...more}
      />
    </>
  );
}
const find = () => screen.getByRole("combobox");
const chosen = () => {
  const id = find().getAttribute("aria-activedescendant");
  const [one, ...more] = screen.getAllByRole("option", { selected: true });
  expect(more).toEqual([]);
  expect(one?.id).toBe(id);
  return one?.textContent;
};

describe("JumpBox", () => {
  it("is used with the keyboard alone, and gives the focus back", async () => {
    const user = userEvent.setup();
    render(<Shed />);
    await user.tab();
    await user.keyboard("{Enter}");
    expect(find()).toHaveFocus();
    expect(chosen()).toContain("Peas");
    await user.keyboard("{ArrowDown}");
    expect(chosen()).toContain("Beans");
    await user.keyboard("{ArrowUp}{ArrowUp}");
    expect(chosen()).toContain("Spade");
    // This one only changes the search.
    await user.keyboard("{Enter}");
    expect(opened).toHaveBeenLastCalledWith("Spade");
    await user.keyboard("{ArrowDown}{Enter}");
    expect(opened).toHaveBeenLastCalledWith("Peas");
    expect(screen.queryByRole("dialog")).toBeNull();
    await vi.waitFor(() =>
      expect(screen.getByRole("button", { name: "Find" })).toHaveFocus(),
    );
  });

  it("goes through the filters with Tab, and leaves its scope with Backspace", async () => {
    const user = userEvent.setup();
    render(<Shed />);
    await user.click(screen.getByRole("button", { name: "Find" }));
    const pressed = () =>
      screen.getByRole("button", { pressed: true }).textContent;
    await user.tab();
    expect(pressed()).toBe("seeds");
    await user.tab({ shift: true });
    await user.tab({ shift: true });
    expect(pressed()).toBe("tools");
    expect(find()).toHaveFocus();
    await user.keyboard("p{Backspace}");
    expect(scoped).not.toHaveBeenCalled();
    await user.keyboard("{Backspace}");
    expect(scoped).toHaveBeenCalledOnce();
  });

  it("marks what was searched for, and says what was found", async () => {
    const user = userEvent.setup();
    render(<Shed message={<p>Not all is here.</p>} />);
    await user.click(screen.getByRole("button", { name: "Find" }));
    await user.keyboard("ea");
    expect(
      [...document.querySelectorAll("mark")].map((one) => one.textContent),
    ).toEqual(["ea", "ea"]);
    expect(screen.getByRole("status").textContent).toBe("3 results");
    screen.getByText("Not all is here.");
    await user.click(screen.getByRole("option", { name: /Beans/ }));
    expect(opened).toHaveBeenLastCalledWith("Beans");
  });
});
