import { render, screen } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import {
  Button,
  Checkbox,
  Chip,
  Choice,
  FigureChoice,
  IconButton,
  Link,
  NumberField,
  SearchField,
  Share,
  Switch,
  Table,
  Tabs,
  TextArea,
  TextField,
  ViewSwitch,
} from "./index.ts";

/** Holds the value, as a page would. */
function Held<T>({
  start,
  children,
}: {
  start: T;
  children: (value: T, set: (value: T) => void) => React.ReactNode;
}) {
  const [value, set] = useState(start);
  return children(value, set);
}

describe("Button, IconButton and Link", () => {
  it("are reached with Tab and pressed with Enter and Space", async () => {
    const user = userEvent.setup();
    const press = vi.fn();
    const remove = vi.fn();
    render(
      <>
        <Button onClick={press}>Save</Button>
        <IconButton icon="close" label="Close" onClick={press} />
        <Link href="#more">More</Link>
        <Chip onRemove={remove} removeLabel="Remove notes">
          notes
        </Chip>
      </>,
    );
    await user.tab();
    expect(screen.getByRole("button", { name: "Save" })).toHaveFocus();
    await user.keyboard("{Enter} ");
    await user.tab();
    expect(screen.getByRole("button", { name: "Close" })).toHaveFocus();
    await user.keyboard("{Enter} ");
    await user.tab();
    expect(screen.getByRole("link", { name: "More" })).toHaveFocus();
    await user.tab();
    await user.keyboard("{Enter}");
    expect(press).toHaveBeenCalledTimes(4);
    expect(remove).toHaveBeenCalledOnce();
  });

  it("keeps the focus while busy and ignores presses", async () => {
    const user = userEvent.setup();
    const press = vi.fn();
    const submit = vi.fn();
    render(
      <form onSubmit={submit}>
        <Button type="submit" busy onClick={press}>
          Save
        </Button>
      </form>,
    );
    await user.tab();
    const button = screen.getByRole("button", { name: "Save" });
    expect(button).toHaveFocus();
    expect(button).toHaveAttribute("aria-busy", "true");
    await user.keyboard("{Enter} ");
    expect(press).not.toHaveBeenCalled();
    expect(submit).not.toHaveBeenCalled();
  });

  it("is skipped when disabled", async () => {
    const user = userEvent.setup();
    render(<Button disabled>Save</Button>);
    await user.tab();
    expect(document.activeElement).toBe(document.body);
  });
});

describe("text fields", () => {
  it("links label, hint and error", async () => {
    const user = userEvent.setup();
    render(
      <>
        <TextField label="Name" hint="Shown to others" error="Too short" />
        <TextArea label="Notes" readOnly defaultValue="kept" />
        <TextField label="Code" disabled />
      </>,
    );
    const name = screen.getByRole("textbox", { name: "Name" });
    expect(name).toHaveAccessibleDescription("Shown to others Too short");
    expect(name).toHaveAttribute("aria-invalid", "true");
    await user.tab();
    await user.keyboard("Ada");
    expect(name).toHaveValue("Ada");
    await user.tab();
    await user.keyboard("!");
    expect(screen.getByRole("textbox", { name: "Notes" })).toHaveFocus();
    expect(screen.getByRole("textbox", { name: "Notes" })).toHaveValue("kept");
    expect(screen.getByRole("textbox", { name: "Code" })).toBeDisabled();
  });

  it("searches and clears with the keyboard", async () => {
    const user = userEvent.setup();
    render(
      <Held start="">
        {(value, set) => (
          <SearchField label="Search" value={value} onValueChange={set} />
        )}
      </Held>,
    );
    const input = screen.getByRole("searchbox", { name: "Search" });
    await user.tab();
    await user.keyboard("abc");
    await user.tab();
    await user.keyboard("{Enter}");
    expect(input).toHaveValue("");
    expect(input).toHaveFocus();
  });
});

describe("NumberField", () => {
  const field = (readOnly?: boolean) => (
    <Held start={4}>
      {(value, set) => (
        <NumberField
          label="Places"
          value={value}
          onValueChange={set}
          min={2}
          max={10}
          step={3}
          readOnly={readOnly ?? false}
        />
      )}
    </Held>
  );

  it("steps with arrows, Home, End and the two buttons within its bounds", async () => {
    const user = userEvent.setup();
    render(field());
    const input = screen.getByRole("spinbutton", { name: "Places" });
    await user.tab();
    expect(
      screen.getByRole("button", { name: "Decrease Places" }),
    ).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(input).toHaveValue("2");
    await user.tab();
    await user.keyboard("{ArrowUp}");
    expect(input).toHaveValue("5");
    await user.keyboard("{ArrowDown}");
    expect(input).toHaveValue("2");
    await user.keyboard("{End}");
    expect(input).toHaveValue("10");
    await user.keyboard("{Home}");
    expect(input).toHaveValue("2");
    await user.tab();
    await user.keyboard(" ");
    expect(input).toHaveValue("5");
  });

  it("takes typed numbers, clamped, and drops anything else", async () => {
    const user = userEvent.setup();
    render(field());
    const input = screen.getByRole("spinbutton", { name: "Places" });
    await user.clear(input);
    await user.type(input, "99{Enter}");
    expect(input).toHaveValue("10");
    await user.clear(input);
    await user.type(input, "many");
    await user.tab();
    expect(input).toHaveValue("10");
  });

  it("can be read but not changed when view only", async () => {
    const user = userEvent.setup();
    render(field(true));
    const input = screen.getByRole("spinbutton", { name: "Places" });
    await user.click(screen.getByRole("button", { name: "Increase Places" }));
    await user.type(input, "{ArrowUp}7{Enter}");
    expect(input).toHaveValue("4");
  });
});

describe("Checkbox and Switch", () => {
  it("toggle with Space, and Enter for the switch", async () => {
    const user = userEvent.setup();
    render(
      <>
        <Held start={false}>
          {(on, set) => (
            <Checkbox label="Keep" checked={on} onCheckedChange={set} />
          )}
        </Held>
        <Held start={false}>
          {(on, set) => (
            <Switch label="Notify" checked={on} onCheckedChange={set} />
          )}
        </Held>
      </>,
    );
    await user.tab();
    await user.keyboard(" ");
    expect(screen.getByRole("checkbox", { name: "Keep" })).toBeChecked();
    await user.tab();
    const toggle = screen.getByRole("switch", { name: "Notify" });
    await user.keyboard(" ");
    expect(toggle).toBeChecked();
    await user.keyboard("{Enter}");
    expect(toggle).not.toBeChecked();
  });

  it("stay as they are when view only", async () => {
    const user = userEvent.setup();
    const change = vi.fn();
    render(
      <>
        <Checkbox label="Keep" checked readOnly onCheckedChange={change} />
        <Switch label="Notify" checked readOnly onCheckedChange={change} />
      </>,
    );
    await user.tab();
    await user.keyboard(" ");
    await user.tab();
    expect(screen.getByRole("switch", { name: "Notify" })).toHaveFocus();
    await user.keyboard(" ");
    expect(change).not.toHaveBeenCalled();
  });
});

describe("Choice and ViewSwitch", () => {
  const options = [
    { value: "a", label: "First", lines: ["One line", "Another line"] },
    { value: "b", label: "Second" },
    { value: "c", label: "Third" },
  ];

  it("move and select with the arrows", async () => {
    const user = userEvent.setup();
    render(
      <>
        <Held start="a">
          {(value, set) => (
            <Choice
              label="Pace"
              options={options}
              value={value}
              onValueChange={set}
            />
          )}
        </Held>
        <Held start="a">
          {(value, set) => (
            <ViewSwitch
              label="View"
              options={options}
              value={value}
              onValueChange={set}
            />
          )}
        </Held>
      </>,
    );
    for (const group of ["Pace", "View"]) {
      await user.tab();
      const radio = (name: string) =>
        screen.getAllByRole("radio", { name })[group === "Pace" ? 0 : 1];
      expect(radio("First")).toHaveFocus();
      // Held down, as a finger does, so that the selection follows the focus.
      await user.keyboard("{ArrowDown>}{/ArrowDown}");
      expect(radio("Second")).toHaveFocus();
      expect(radio("Second")).toBeChecked();
      await user.keyboard("{End}");
      expect(radio("Third")).toHaveFocus();
      await user.keyboard(" ");
      expect(radio("Third")).toBeChecked();
      await user.keyboard("{Home} ");
      expect(radio("First")).toBeChecked();
    }
    expect(
      screen.getAllByRole("radio", { name: "First" })[0],
    ).toHaveAccessibleDescription("One lineAnother line");
    expect(screen.getByRole("radiogroup", { name: "Pace" })).toBeDefined();
  });

  it("keeps a view only choice", async () => {
    const user = userEvent.setup();
    const change = vi.fn();
    render(
      <Choice
        label="Pace"
        options={options}
        value="a"
        readOnly
        error="Ask for access"
        onValueChange={change}
      />,
    );
    await user.tab();
    await user.keyboard("{ArrowDown>}{/ArrowDown}");
    await user.click(screen.getByText("Third"));
    expect(change).not.toHaveBeenCalled();
    expect(
      screen.getByRole("radiogroup", { name: "Pace" }),
    ).toHaveAccessibleDescription("Ask for access");
  });
});

describe("Tabs and Table", () => {
  it("moves between tabs with arrows, Home and End", async () => {
    const user = userEvent.setup();
    render(
      <Tabs
        label="Parts"
        tabs={["One", "Two", "Three"].map((label) => ({
          value: label,
          label,
          content: `About ${label}`,
        }))}
      />,
    );
    const tab = (name: string) => screen.getByRole("tab", { name });
    await user.tab();
    expect(tab("One")).toHaveFocus();
    await user.keyboard("{ArrowRight}");
    expect(tab("Two")).toHaveAttribute("aria-selected", "true");
    await user.keyboard("{End}");
    expect(tab("Three")).toHaveFocus();
    await user.keyboard("{Home}");
    expect(tab("One")).toHaveFocus();
    await user.tab();
    expect(screen.getByRole("tabpanel", { name: "One" })).toHaveFocus();
  });

  it("counts in the name of a tab, and keeps what stands beside", async () => {
    const user = userEvent.setup();
    render(
      <Tabs
        label="Parts"
        end={<Button>Add</Button>}
        beside={<p>Always here</p>}
        tabs={[
          { value: "a", label: "One", count: 3, waits: true, content: "First" },
          { value: "b", label: "Two", count: 0, content: "Second" },
        ]}
      />,
    );
    screen.getByRole("tab", { name: "One 3" });
    await user.click(screen.getByRole("tab", { name: "Two" }));
    screen.getByText("Second");
    screen.getByText("Always here");
    screen.getByRole("button", { name: "Add" });
  });

  it("is a real table with a caption and headers", () => {
    render(
      <Table
        caption="Parts"
        columns={[{ header: "Name" }, { header: "Size", align: "end" }]}
        rows={[{ id: "1", cells: ["Lid", "4"] }]}
      />,
    );
    expect(screen.getByRole("table", { name: "Parts" })).toBeDefined();
    expect(screen.getByRole("columnheader", { name: "Size" })).toHaveProperty(
      "className",
      "header end",
    );
    expect(screen.getByRole("rowheader", { name: "Lid" })).toBeDefined();
    expect(screen.getByRole("cell", { name: "4" })).toBeDefined();
  });
});

describe("Table, Share and FigureChoice", () => {
  it("reads the sums as the last row", () => {
    render(
      <Table
        caption="Water"
        columns={[{ header: "Bed" }, { header: "Share" }]}
        rows={[{ id: "1", cells: ["Herbs", <Share key="s" value={0.004} />] }]}
        foot={["Everything", <Share key="s" value={1} />]}
      />,
    );
    screen.getByRole("row", { name: "Herbs <1%" });
    screen.getByRole("row", { name: "Everything 100%" });
  });

  it("chooses a figure with the keyboard", async () => {
    const user = userEvent.setup();
    render(
      <Held start="day">
        {(value, set) => (
          <FigureChoice
            label="Period"
            value={value}
            onValueChange={set}
            options={[
              { value: "day", label: "Today", figure: "2 l", text: "Tuesday" },
              { value: "week", label: "Week", figure: "9 l", text: "All" },
            ]}
          />
        )}
      </Held>,
    );
    await user.tab();
    await user.keyboard("{ArrowRight>}{/ArrowRight}");
    expect(screen.getByRole("radio", { name: "Week 9 l All" })).toBeChecked();
  });
});
