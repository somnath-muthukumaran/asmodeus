import { render, screen, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import {
  Logo,
  MenuEntry,
  MenuGroup,
  PageHead,
  Sidebar,
  SidebarPerson,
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
