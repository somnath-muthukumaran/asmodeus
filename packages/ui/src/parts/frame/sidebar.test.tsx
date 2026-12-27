import { render, screen, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import {
  Flyout,
  Logo,
  lettersOf,
  Mark,
  MenuEntry,
  MenuGroup,
  PaceBar,
  PageHead,
  Sidebar,
  SidebarButton,
  SidebarPerson,
  SidebarSwitch,
} from "../../index.ts";

const button = (name: string | RegExp) => screen.getByRole("button", { name });

describe("Sidebar", () => {
  it("holds head, menu, person and tools in the order of the keyboard", async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(
      <Sidebar
        label="Places"
        head="Garden"
        toggle={{ label: "Narrow it", onClick }}
        person={<button type="button">Who</button>}
        tools={<button type="button">Tool</button>}
      >
        <MenuGroup>
          <MenuEntry icon="home" label="Orchard" href="#trees" />
        </MenuGroup>
      </Sidebar>,
    );
    const nav = screen.getByRole("navigation", { name: "Places" });
    expect(nav.textContent).toContain("Garden");
    expect(button("Narrow it")).toHaveAttribute("aria-expanded", "true");
    await user.tab();
    expect(button("Narrow it")).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(onClick).toHaveBeenCalledOnce();
    await user.tab();
    expect(within(nav).getByRole("link")).toHaveFocus();
    await user.tab();
    expect(button("Who")).toHaveFocus();
    await user.tab();
    expect(button("Tool")).toHaveFocus();
  });

  it("says that it is collapsed, and can be without head and foot", () => {
    const { rerender } = render(
      <Sidebar
        label="Places"
        collapsed
        toggle={{ label: "Widen it", onClick: () => {} }}
      />,
    );
    expect(button("Widen it")).toHaveAttribute("aria-expanded", "false");
    rerender(<Sidebar label="Places" />);
    expect(screen.queryByRole("button")).toBeNull();
  });
});

describe("SidebarPerson", () => {
  it("names the person and opens their menu", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    render(
      <SidebarPerson
        name="Ada Bell"
        note="Gardener"
        items={[{ label: "Preferences", onSelect }]}
      />,
    );
    await user.click(button(/Ada Bell.*Gardener/));
    await user.click(screen.getByRole("menuitem", { name: "Preferences" }));
    expect(onSelect).toHaveBeenCalledOnce();
  });

  it("keeps the name when collapsed", () => {
    render(<SidebarPerson name="Ada Bell" collapsed items={[]} />);
    expect(button("Ada Bell")).toHaveAttribute("title", "Ada Bell");
  });
});

describe("Logo", () => {
  it("is named, and only the full one has the name drawn", () => {
    const { rerender } = render(<Logo label="Garden" />);
    const logo = () => screen.getByRole("img", { name: "Garden" });
    expect(logo().querySelectorAll("polygon")).toHaveLength(3);
    expect(logo().querySelector("path")).not.toBeNull();
    const shapes = () =>
      [...logo().querySelectorAll("polygon")].map((p) =>
        p.getAttribute("points"),
      );
    const full = shapes();
    rerender(<Logo label="Garden" variant="mark" />);
    expect(logo().querySelector("path")).toBeNull();
    expect(shapes()).toEqual(full);
    rerender(<Logo label="Garden" variant="small" />);
    expect(shapes()).not.toEqual(full);
  });
});

describe("PageHead", () => {
  it("has a title that can take the focus but is not a tab stop", () => {
    render(<PageHead title="Orchard" />);
    const title = screen.getByRole("heading", { name: "Orchard" });
    title.focus();
    expect(title).toHaveFocus();
    expect(title).toHaveAttribute("tabindex", "-1");
  });
});

describe("SidebarSwitch", () => {
  const groups = (onSelect: () => void) => [
    {
      heading: "Plots",
      items: [
        { label: "North", mark: "NO", current: true, onSelect },
        {
          label: "South",
          note: "Fallow",
          current: false,
          count: { value: 4, label: "4 to water" },
          onSelect,
        },
      ],
    },
    { items: [{ label: "Rent one", icon: "plus" as const, onSelect }] },
  ];

  it("says where one is and leads elsewhere by keyboard", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    render(
      <SidebarSwitch
        action="Change plot"
        name="North"
        note="Beans"
        mark="NO"
        groups={groups(onSelect)}
      />,
    );
    const trigger = button("Beans North. Change plot");
    await user.tab();
    expect(trigger).toHaveFocus();
    await user.keyboard("{Enter}");
    const plots = screen.getAllByRole("menuitemradio");
    expect(plots.map((p) => p.getAttribute("aria-checked"))).toEqual([
      "true",
      "false",
    ]);
    expect(plots[1]?.textContent).toMatch("4 to water");
    await user.keyboard("{ArrowDown}{Enter}");
    expect(onSelect).toHaveBeenCalledOnce();
    expect(screen.queryByRole("menu")).toBeNull();
    expect(trigger).toHaveFocus();
  });

  it("keeps its name while it is narrow", () => {
    render(
      <SidebarSwitch
        action="Change plot"
        name="North"
        mark="NO"
        collapsed
        groups={groups(() => {})}
      />,
    );
    expect(button("North. Change plot")).toHaveAttribute("title", "North");
  });
});

it("a sidebar button says its keys, and keeps its name while narrow", async () => {
  const onClick = vi.fn();
  const props = { icon: "plus", label: "Sow", keys: "⌘N", onClick } as const;
  const { rerender } = render(
    <SidebarButton {...props} keyshortcuts="Meta+N" />,
  );
  expect(button("Sow")).toHaveAttribute("aria-keyshortcuts", "Meta+N");
  expect(screen.getByText("⌘N")).toBeDefined();
  rerender(<SidebarButton {...props} collapsed />);
  await userEvent.click(button("Sow"));
  expect(onClick).toHaveBeenCalledOnce();
  expect(screen.queryByText("⌘N")).toBeNull();
});

it("a panel beside the sidebar opens, closes and gives the focus back", async () => {
  const user = userEvent.setup();
  render(
    <Flyout title="Water" trigger={<button type="button">How much</button>}>
      <PaceBar
        label="Barrel"
        note="Full at 6"
        used={0.4}
        pace={0.5}
        valueText="40%"
        text="Lasts"
      />
      <PaceBar label="Can" used={2} valueText="100%" text="Hidden" small />
    </Flyout>,
  );
  await user.click(button("How much"));
  const panel = screen.getByRole("dialog", { name: "Water" });
  expect(panel.textContent).toMatch(/Barrel.*Full at 6.*40%.*Lasts/);
  expect(panel.textContent).not.toMatch("Hidden");
  await user.keyboard("{Escape}");
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(button("How much")).toHaveFocus();
});

it("makes letters of a name", () => {
  expect(
    ["Water Butt of Ada", "Shed", "", " x "].map((n) => lettersOf(n)),
  ).toEqual(["WB", "SH", "", "X"]);
  render(<Mark text="WB" name="Water Butt" />);
  expect(screen.getByRole("img", { name: "Water Butt" })).toBeDefined();
});
