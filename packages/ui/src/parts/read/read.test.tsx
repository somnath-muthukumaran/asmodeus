import { render, screen, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import {
  type ChangeLine,
  ChangeLines,
  CodeBlock,
  CommentBeside,
  DocumentText,
} from "../../index.ts";

const button = (name: string) => screen.getByRole("button", { name });
const long = "w".repeat(2000);

describe("DocumentText", () => {
  it("keeps the meaning of what it is given", () => {
    render(
      <DocumentText>
        <h2>Bread</h2>
        <a href="#oven">Oven</a>
        <p>{long}</p>
      </DocumentText>,
    );
    screen.getByRole("heading", { level: 2, name: "Bread" });
    screen.getByRole("link", { name: "Oven" });
    screen.getByText(long);
  });
});

describe("CodeBlock", () => {
  it("copies through the callback and says so", async () => {
    const user = userEvent.setup();
    const onCopy = vi.fn();
    const { rerender } = render(
      <CodeBlock file="a.js" code="one()" onCopy={onCopy} />,
    );
    await user.click(button("Copy"));
    expect(onCopy).toHaveBeenCalledWith("one()");
    rerender(<CodeBlock file="a.js" code="one()" onCopy={onCopy} copied />);
    button("Copied");
  });

  it("can be reached by keyboard and numbers its lines", async () => {
    const user = userEvent.setup();
    const { container } = render(
      <CodeBlock code={"a\nb\n"} label="Sample" lineNumbers />,
    );
    const region = screen.getByRole("region", { name: "Sample" });
    await user.tab();
    expect(region.querySelector("pre")).toHaveFocus();
    expect(container.querySelector("code")?.textContent).toBe("1a\n2b\n");
  });

  it("takes empty, long and 500 lines", () => {
    const { container, rerender } = render(<CodeBlock code="" />);
    rerender(<CodeBlock code={long} />);
    screen.getByText(long);
    rerender(<CodeBlock code={"x\n".repeat(500)} lineNumbers />);
    expect(container.querySelectorAll("code > span")).toHaveLength(500);
  });
});

const same = (at: number): ChangeLine => ({
  kind: "same",
  before: at,
  after: at,
  text: `line ${at}`,
});

describe("ChangeLines side by side", () => {
  it("pairs what was removed with what was added, and counts a gap", () => {
    render(
      <ChangeLines
        label="soup"
        split
        lines={[
          { kind: "removed", before: 3, text: "old" },
          { kind: "added", after: 3, text: "new" },
          { kind: "added", after: 4, text: "more" },
          { kind: "gap", count: 2 },
          same(7),
        ]}
      />,
    );
    const rows = screen.getAllByRole("row").map((row) => row.textContent);
    expect(rows.slice(1)).toEqual([
      "3−Removedold3+Addednew",
      "4+Addedmore",
      "2 unchanged lines not shown",
      "7Sameline 77Sameline 7",
    ]);
  });

  it("writes out characters that change the reading direction", () => {
    render(
      <ChangeLines
        label="soup"
        lines={[{ kind: "added", after: 1, text: "a\u202eb\u2066c\td" }]}
      />,
    );
    screen.getByText("a⟨U+202E⟩b⟨U+2066⟩c d", {
      normalizer: (t) => t.replace("\t", " "),
    });
  });
});

describe("ChangeLines", () => {
  it("shows one version without the numbers of before", () => {
    render(
      <ChangeLines
        label="Soup"
        single
        lines={[{ kind: "added", after: 2, text: "salt" }]}
      />,
    );
    expect(
      screen.getAllByRole("columnheader").map((one) => one.textContent),
    ).toEqual(["After", "Change", "Text"]);
    expect(screen.getAllByRole("cell")).toHaveLength(3);
  });

  const lines: ChangeLine[] = [
    { kind: "removed", before: 3, text: "old" },
    { kind: "added", after: 3, text: "new", below: "A remark" },
    same(4),
  ];

  it("gives every line a word and both numbers", () => {
    render(<ChangeLines label="soup" lines={lines} />);
    const rows = within(screen.getByRole("region", { name: "soup" }))
      .getAllByRole("row")
      .map((row) => row.textContent);
    expect(rows.slice(1)).toEqual([
      "3−Removedold",
      "3+Addednew",
      "A remark",
      "44Sameline 4",
    ]);
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("comments on a line with the keyboard", async () => {
    const user = userEvent.setup();
    const onComment = vi.fn();
    render(<ChangeLines label="soup" lines={lines} onComment={onComment} />);
    await user.tab();
    await user.tab();
    expect(button("Comment on removed line 3")).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(onComment).toHaveBeenCalledWith(lines[0]);
    button("Comment on line 3");
  });

  it("offers no comment on a line that cannot have one", () => {
    render(
      <ChangeLines
        label="soup"
        lines={lines}
        onComment={() => {}}
        canComment={(line) => line.after !== undefined}
      />,
    );
    expect(
      screen.queryByRole("button", { name: "Comment on removed line 3" }),
    ).toBeNull();
    button("Comment on line 3");
  });

  it("opens a folded run and keeps the focus in it", async () => {
    const user = userEvent.setup();
    render(
      <ChangeLines
        label="soup"
        lines={[{ kind: "fold", lines: [same(1), same(2)] }, same(3)]}
        onComment={() => {}}
      />,
    );
    expect(screen.queryByText("line 1")).toBeNull();
    await user.click(button("Show 2 unchanged lines"));
    screen.getByText("line 2");
    expect(button("Comment on line 1")).toHaveFocus();
  });

  const stops = () =>
    screen.getAllByRole("button").filter((b) => b.tabIndex === 0);

  it("has exactly one tab stop with 500 lines", () => {
    render(
      <ChangeLines
        label="soup"
        lines={Array.from({ length: 500 }, (_, at) => same(at + 1))}
        onComment={() => {}}
      />,
    );
    expect(screen.getAllByRole("button")).toHaveLength(500);
    expect(stops()).toEqual([button("Comment on line 1")]);
  });

  it("moves between lines and folds with arrows, Home and End", async () => {
    const user = userEvent.setup();
    render(
      <>
        <ChangeLines
          label="soup"
          lines={[...lines, { kind: "fold", lines: [same(7), same(8)] }]}
          onComment={() => {}}
        />
        <button type="button">After</button>
      </>,
    );
    await user.tab();
    await user.tab();
    const fold = button("Show 2 unchanged lines");
    await user.keyboard("{ArrowUp}");
    expect(button("Comment on removed line 3")).toHaveFocus();
    await user.keyboard("{ArrowDown}");
    expect(button("Comment on line 3")).toHaveFocus();
    await user.keyboard("{ArrowDown}{ArrowDown}");
    expect(fold).toHaveFocus();
    await user.keyboard("{ArrowDown}");
    expect(fold).toHaveFocus();
    await user.keyboard("{Home}");
    expect(button("Comment on removed line 3")).toHaveFocus();
    await user.keyboard("{End}");
    expect(fold).toHaveFocus();
    await user.tab();
    expect(button("After")).toHaveFocus();
    await user.tab({ shift: true });
    expect(fold).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(button("Comment on line 7")).toHaveFocus();
    expect(stops()).toEqual([button("Comment on line 7"), button("After")]);
    await user.keyboard("{ArrowDown}");
    expect(button("Comment on line 8")).toHaveFocus();
  });

  it("keeps a stop when the line that had it is gone", async () => {
    const user = userEvent.setup();
    const { rerender } = render(
      <ChangeLines label="soup" lines={lines} onComment={() => {}} />,
    );
    await user.tab();
    await user.tab();
    await user.keyboard("{End}");
    rerender(
      <ChangeLines
        label="soup"
        lines={lines.slice(0, 2)}
        onComment={() => {}}
      />,
    );
    expect(stops()).toEqual([button("Comment on removed line 3")]);
  });

  it("leaves the keys and Tab order of what is below a line alone", async () => {
    const user = userEvent.setup();
    render(
      <ChangeLines
        label="soup"
        lines={[
          {
            ...same(1),
            below: (
              <>
                <input aria-label="Note" defaultValue="abc" />
                <button type="button">Send</button>
              </>
            ),
          },
          same(2),
        ]}
        onComment={() => {}}
      />,
    );
    const field = screen.getByRole("textbox", { name: "Note" });
    await user.click(field);
    await user.keyboard("{ArrowDown}{ArrowUp}{End}{Home}");
    expect(field).toHaveFocus();
    await user.tab();
    expect(button("Send")).toHaveFocus();
    await user.keyboard("{ArrowDown}");
    expect(button("Send")).toHaveFocus();
  });

  it("takes none, one folded and 500 lines", () => {
    const { rerender } = render(<ChangeLines label="soup" lines={[]} />);
    expect(screen.getAllByRole("row")).toHaveLength(1);
    rerender(
      <ChangeLines label="soup" lines={[{ kind: "fold", lines: [same(1)] }]} />,
    );
    button("Show 1 unchanged line");
    const start = performance.now();
    rerender(
      <ChangeLines
        label="soup"
        lines={Array.from({ length: 500 }, (_, at) => same(at + 1))}
        onComment={() => {}}
      />,
    );
    expect(screen.getAllByRole("row")).toHaveLength(501);
    expect(performance.now() - start).toBeLessThan(5000);
  });
});

describe("CommentBeside", () => {
  it("answers with Enter and resolves", async () => {
    const user = userEvent.setup();
    const onAnswer = vi.fn();
    const onResolve = vi.fn();
    const onDraftChange = vi.fn();
    render(
      <CommentBeside
        who="Sage Miller"
        when="now"
        text="Too salty?"
        answers={[{ who: "Basil", text: "No." }]}
        onAnswer={onAnswer}
        onResolve={onResolve}
        onDraftChange={onDraftChange}
      />,
    );
    screen.getByRole("article", { name: "Sage Miller, now" });
    screen.getByText("Open");
    screen.getByText("No.");
    const field = screen.getByRole("textbox", { name: "Reply" });
    await user.type(field, "   {Enter}");
    expect(onAnswer).not.toHaveBeenCalled();
    await user.clear(field);
    await user.type(field, "Less {Enter}");
    expect(onAnswer).toHaveBeenCalledWith("Less");
    expect(onDraftChange).toHaveBeenLastCalledWith("");
    expect(field).toHaveValue("");
    await user.click(button("Resolve"));
    expect(onResolve).toHaveBeenCalledOnce();
  });

  it.each([
    ["resolved", "Resolved", false],
    ["outdated", "Outdated", true],
  ] as const)("says %s in a word", (state, word, canResolve) => {
    render(
      <CommentBeside
        who={long}
        when="now"
        text={long}
        state={state}
        note="It moved."
        onResolve={() => {}}
        onAnswer={() => {}}
      />,
    );
    screen.getByText(word);
    screen.getByText("It moved.");
    expect(screen.queryByRole("button") !== null).toBe(canResolve);
    expect(screen.queryByRole("textbox") !== null).toBe(canResolve);
  });
});
