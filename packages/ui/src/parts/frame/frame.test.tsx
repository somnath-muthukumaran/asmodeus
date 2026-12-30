import { render, screen, waitFor, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import {
  Button,
  FullWindow,
  MenuEntry,
  MenuGroup,
  PageHead,
  PageState,
  Path,
  SettingsGroup,
  SettingsRow,
  Steps,
  ViewMenu,
} from "../../index.ts";

const button = (name: string) => screen.getByRole("button", { name });
const many = Array.from({ length: 500 }, (_, at) => `Item ${at + 1}`);

describe("MenuEntry and MenuGroup", () => {
  it("names the entry with its count and state, and marks the current one", async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(
      <MenuGroup heading="Places">
        <MenuEntry
          icon="inbox"
          label="Letters"
          current
          count={{ value: 6, label: "6 to open" }}
          state={{ value: 1, label: "1 running", busy: true }}
          onClick={onClick}
        />
        <MenuEntry icon="home" label="Orchard" note="Trees" href="#trees" />
      </MenuGroup>,
    );
    const list = screen.getByRole("list", { name: "Places" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(2);
    const first = within(list).getByRole("button");
    expect(first.textContent).toContain("Letters");
    expect(first.textContent).toContain("1 running");
    expect(first.textContent).toContain("6 to open");
    expect(first).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link")).toHaveAttribute("href", "#trees");
    await user.tab();
    await user.keyboard("{Enter}");
    expect(onClick).toHaveBeenCalledOnce();
  });

  it("keeps its name and shows a tooltip when collapsed", async () => {
    const user = userEvent.setup();
    render(<MenuEntry icon="home" label="Orchard" collapsed />);
    await user.tab();
    expect(button("Orchard")).toHaveFocus();
    expect((await screen.findByRole("tooltip")).textContent).toBe("Orchard");
  });

  it("takes none and 500 entries", () => {
    const { rerender } = render(<MenuGroup heading="Places" />);
    expect(screen.queryAllByRole("listitem")).toHaveLength(0);
    const start = performance.now();
    rerender(
      <MenuGroup heading="Places">
        {many.map((name) => (
          <MenuEntry key={name} icon="home" label={name} />
        ))}
      </MenuGroup>,
    );
    expect(screen.getAllByRole("listitem")).toHaveLength(500);
    expect(performance.now() - start).toBeLessThan(5000);
  });
});

describe("PageHead and Path", () => {
  it("shows title, count, text, buttons and Back", async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(
      <PageHead
        title="Beds"
        count="3 beds"
        text="All of them."
        back={{ onClick }}
        actions={<Button>New bed</Button>}
      />,
    );
    screen.getByRole("heading", { level: 1, name: "Beds" });
    screen.getByText("3 beds");
    screen.getByText("All of them.");
    button("New bed");
    await user.click(button("Back"));
    expect(onClick).toHaveBeenCalledOnce();
  });

  it("uses the word and title it is given for Back", () => {
    render(
      <PageHead
        title="Beds"
        back={{ label: "Shed", title: "Back to Shed", onClick: () => {} }}
      />,
    );
    expect(button("Back to Shed").textContent).toBe("Shed");
  });

  it("makes every step but the current page something to press", async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(
      <Path
        steps={[
          { label: "Garden", onClick },
          { label: "South", href: "#south" },
          { label: "Bed 3" },
        ]}
      />,
    );
    screen.getByRole("navigation", { name: "Path" });
    expect(screen.getByText("Bed 3")).toHaveAttribute("aria-current", "page");
    await user.tab();
    await user.keyboard("{Enter}");
    expect(onClick).toHaveBeenCalledOnce();
    await user.tab();
    expect(screen.getByRole("link", { name: "South" })).toHaveFocus();
  });

  it("takes none, one and 500 steps", () => {
    const { rerender } = render(<Path steps={[]} />);
    expect(screen.queryAllByRole("listitem")).toHaveLength(0);
    rerender(<Path steps={[{ label: "Garden" }]} />);
    expect(screen.queryByRole("button")).toBeNull();
    rerender(<Path steps={many.map((label) => ({ label }))} />);
    expect(screen.getAllByRole("listitem")).toHaveLength(500);
  });
});

function Views({ onValue }: { onValue: (value: string) => void }) {
  const [value, set] = useState("kind");
  const [weeds, setWeeds] = useState(false);
  return (
    <ViewMenu
      current={value}
      groups={[
        {
          kind: "one",
          heading: "Group by",
          value,
          onValueChange: (next) => {
            set(next);
            onValue(next);
          },
          options: [
            { value: "kind", label: "Kind" },
            { value: "month", label: "Month" },
          ],
        },
        {
          kind: "onOff",
          heading: "Also",
          options: [
            { label: "Weeds", checked: weeds, onCheckedChange: setWeeds },
          ],
        },
      ]}
    />
  );
}

describe("ViewMenu", () => {
  it("stays open while choosing and gives the focus back", async () => {
    const user = userEvent.setup();
    const onValue = vi.fn();
    render(<Views onValue={onValue} />);
    await user.tab();
    const trigger = button("View· kind");
    await user.keyboard("{Enter}");
    screen.getByRole("group", { name: "Group by" });
    await user.keyboard("{ArrowDown}{Enter}");
    expect(onValue).toHaveBeenCalledWith("month");
    expect(screen.getByRole("menuitemradio", { name: "Month" })).toBeChecked();
    await user.keyboard("{ArrowDown}{Enter}");
    const weeds = screen.getByRole("menuitemcheckbox", { name: "Weeds" });
    expect(weeds).toBeChecked();
    expect(weeds.textContent).toBe("WeedsOn");
    await user.keyboard("{Escape}");
    await waitFor(() => expect(trigger).toHaveFocus());
    expect(screen.queryByRole("menu")).toBeNull();
  });
});

function Window({ next = () => {} }: { next?: () => void }) {
  const [open, set] = useState(false);
  return (
    <>
      <Button onClick={() => set(true)}>Plant</Button>
      <FullWindow
        open={open}
        onOpenChange={set}
        title="New bed"
        steps={[
          { label: "Soil", state: "done" },
          { label: "Seeds", state: "now" },
          { label: "Water", state: "next" },
        ]}
        back={{ onClick: () => {} }}
        next={{ onClick: next }}
        hint="Pick one."
      >
        <Views onValue={() => {}} />
      </FullWindow>
    </>
  );
}

describe("FullWindow", () => {
  it("says a word for every step and has back, next and close", async () => {
    const user = userEvent.setup();
    const next = vi.fn();
    render(<Window next={next} />);
    await user.click(button("Plant"));
    screen.getByRole("dialog", { name: "New bed" });
    const steps = within(
      screen.getByRole("list", { name: "Steps" }),
    ).getAllByRole("listitem");
    expect(steps.map((step) => step.textContent)).toEqual([
      "SoilDone",
      "SeedsNow",
      "WaterNext",
    ]);
    expect(steps[1]).toHaveAttribute("aria-current", "step");
    button("Previous");
    screen.getByText("Pick one.");
    await user.click(button("Continue"));
    expect(next).toHaveBeenCalledOnce();
    await user.click(button("Back"));
    await waitFor(() => expect(button("Plant")).toHaveFocus());
  });

  it("closes only the top layer with Esc", async () => {
    const user = userEvent.setup();
    render(<Window />);
    await user.click(button("Plant"));
    await user.click(button("View· kind"));
    screen.getByRole("menu");
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("menu")).toBeNull();
    screen.getByRole("dialog");
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    await waitFor(() => expect(button("Plant")).toHaveFocus());
  });
});

describe("SettingsRow", () => {
  it("puts label, line and control in a named box", () => {
    render(
      <SettingsGroup heading="Greenhouse">
        <SettingsRow label="Light" text="For every bed">
          <Button>Change</Button>
        </SettingsRow>
      </SettingsGroup>,
    );
    screen.getByRole("heading", { name: "Greenhouse" });
    screen.getByText("Light");
    screen.getByText("For every bed");
    button("Change");
  });
});

describe("Steps", () => {
  it("says which are done and which is open", () => {
    render(<Steps label="Way" steps={["Dig", "Sow", "Pick"]} current={1} />);
    const steps = screen.getAllByRole("listitem");
    expect(steps.map((step) => step.getAttribute("aria-current"))).toEqual([
      null,
      "step",
      null,
    ]);
    expect(steps[0]?.textContent).toBe("DigDone");
    expect(steps[1]?.textContent).toBe("2Sow");
  });
});

describe("PageState", () => {
  it.each([
    ["loading", "status", "Loading…", false],
    ["empty", undefined, "Nothing here yet", false],
    ["no_match", "status", "Nothing matches", false],
    ["error", "alert", "This did not load", false],
    ["view_only", undefined, "View only", true],
    ["offline", "status", "No connection", true],
  ] as const)("%s has its word", (kind, role, word, keeps) => {
    render(
      <PageState kind={kind} text="More words.">
        <span>Content</span>
      </PageState>,
    );
    screen.getByText(word);
    screen.getByText("More words.");
    if (role) expect(screen.getByRole(role).textContent).toContain(word);
    expect(screen.queryByText("Content") !== null).toBe(keeps);
  });

  it("shows the content alone without a kind, and an action", async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    const { rerender } = render(<PageState>Content</PageState>);
    screen.getByText("Content");
    rerender(
      <PageState
        kind="error"
        title="Gone"
        action={<Button onClick={onClick}>Again</Button>}
      />,
    );
    screen.getByRole("heading", { name: "Gone" });
    await user.click(button("Again"));
    expect(onClick).toHaveBeenCalledOnce();
  });
});
