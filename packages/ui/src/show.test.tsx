import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  Avatar,
  Count,
  EmptyState,
  Flag,
  Icon,
  KeyLine,
  Loading,
  Progress,
  Status,
} from "./index.ts";

describe("Status, Flag and Count", () => {
  it("always show a word", () => {
    render(
      <>
        <Status tone="good" word="Done" />
        <Flag tone="warn" word="Late" />
        <Count count={6} label="6 waiting" waiting />
      </>,
    );
    expect(screen.getByText("Done")).toBeDefined();
    expect(screen.getByText("Late")).toBeDefined();
    expect(screen.getByText("6 waiting")).toBeDefined();
    expect(screen.getByText("6").getAttribute("aria-hidden")).toBe("true");
  });

  it("refuse an empty word", () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() => render(<Status tone="bad" word=" " />)).toThrow("word");
    expect(() => render(<Flag tone="bad" word="" />)).toThrow("word");
    expect(() => render(<Count count={1} label="" />)).toThrow("word");
    quiet.mockRestore();
  });

  it("cannot be written without one", () => {
    const without = () => [
      // @ts-expect-error the word is required
      <Status key="a" tone="good" />,
      // @ts-expect-error the word is required
      <Flag key="b" tone="good" />,
      // @ts-expect-error the word is required
      <Count key="c" count={1} />,
    ];
    expect(without).toBeDefined();
  });
});

describe("the other things to show", () => {
  it("names an avatar and shortens the name", () => {
    render(
      <>
        <Avatar name="Robin Example Stone" />
        <Avatar name="Kim" />
      </>,
    );
    expect(
      screen.getByRole("img", { name: "Robin Example Stone" }).textContent,
    ).toBe("RS");
    expect(screen.getByRole("img", { name: "Kim" }).textContent).toBe("KI");
  });

  it("gives progress a name and a value in words", () => {
    render(<Progress label="Import" value={3} max={8} valueText="3 of 8" />);
    const bar = screen.getByRole("progressbar", { name: "Import" });
    expect(bar).toHaveAttribute("aria-valuenow", "3");
    expect(bar).toHaveAttribute("aria-valuetext", "3 of 8");
    expect(screen.getByText("3 of 8")).toBeDefined();
  });

  it("says that it loads, and what is empty or wrong", () => {
    render(
      <>
        <Loading />
        <EmptyState
          role="alert"
          title="Could not load"
          text="Try once more."
          action={<button type="button">Try again</button>}
        />
        <KeyLine keys={[{ key: "⌘K", does: "Search" }]} />
      </>,
    );
    expect(screen.getByRole("status").textContent).toBe("Loading…");
    expect(screen.getByRole("alert").textContent).toContain("Try once more.");
    expect(
      screen.getByRole("heading", { name: "Could not load" }),
    ).toBeDefined();
    expect(screen.getByRole("button", { name: "Try again" })).toBeDefined();
    expect(screen.getByRole("listitem").textContent).toBe("⌘KSearch");
  });

  it("hides an icon from reading unless it has a label", () => {
    const { container } = render(
      <>
        <Icon name="home" />
        <Icon name="merge" label="Merged" />
      </>,
    );
    expect(container.querySelector("svg")).toHaveAttribute(
      "aria-hidden",
      "true",
    );
    expect(screen.getByRole("img", { name: "Merged" })).toBeDefined();
  });
});
