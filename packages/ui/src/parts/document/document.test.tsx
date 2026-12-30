import { render, screen, waitFor, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import {
  ComparedText,
  compareParts,
  DocumentEditor,
  DocumentParts,
  type SavedFirst,
  SuggestedText,
  Written,
} from "../../index.ts";
import { compareWords, findWords, plainWords } from "./words.ts";

const button = (name: string) => screen.getByRole("button", { name });
const words = (tag: string, within: ParentNode = document) =>
  [...within.querySelectorAll(tag)].map((one) => one.textContent);

describe("comparing", () => {
  it("finds the words that differ", () => {
    expect(
      compareWords("bake it for ten minutes".split(" "), [
        ..."bake it slowly for twenty minutes".split(" "),
      ]),
    ).toEqual([
      { kind: "same", words: ["bake", "it"] },
      { kind: "added", words: ["slowly"] },
      { kind: "same", words: ["for"] },
      { kind: "removed", words: ["ten"] },
      { kind: "added", words: ["twenty"] },
      { kind: "same", words: ["minutes"] },
    ]);
    expect(compareWords([], [])).toEqual([]);
  });

  it("is quick with long texts that share nothing", () => {
    const long = (word: string) =>
      Array.from({ length: 9000 }, (_, at) => `${word}${at}`);
    expect(compareWords(long("a"), long("b")).map((one) => one.kind)).toEqual([
      "removed",
      "added",
    ]);
  });

  it("matches parts by their id, also when they are gone or new", () => {
    const part = (id: string, text = id) => ({ id, text });
    expect(
      compareParts(
        [part("a"), part("b"), part("c")],
        [part("n"), part("a"), part("c", "other")],
      ).map((one) => `${one.id} ${one.kind}`),
    ).toEqual(["n added", "a same", "b removed", "c changed"]);
  });

  it("reads Markdown without its marks", () => {
    expect(
      plainWords(
        "- [ ] Take **two** [jars](https://a.b), `salt` and snake_case\n\n| a | b |\n| --- | --- |",
      ).join(" "),
    ).toBe("Take two jars, salt and snake_case a b");
  });

  it("shows new and gone words in the formatted text", () => {
    const { container } = render(
      <ComparedText
        before={[
          { id: "1", text: "Bake it for **ten** minutes." },
          { id: "2", text: "Add seeds" },
          { id: "3", text: "Rest" },
        ]}
        after={[
          { id: "1", text: "Bake it for **twenty** minutes." },
          { id: "3", text: "Rest" },
        ]}
        onlyChanges
      />,
    );
    const changed = screen.getByRole("region", { name: "Changed" });
    expect(words("ins", changed)).toEqual(["twenty"]);
    expect(words("del", changed)).toEqual(["ten"]);
    expect(changed.textContent).not.toContain("**");
    within(screen.getByRole("region", { name: "Removed" })).getByText(
      "Add seeds",
    );
    expect(container.textContent).not.toContain("Rest");
  });

  it("keeps the headings above a change, and no others", () => {
    const same = [
      { id: "1", text: "# Bread" },
      { id: "2", text: "## Dough" },
      { id: "3", text: "Knead it" },
      { id: "4", text: "## Oven" },
    ];
    const { container } = render(
      <ComparedText
        before={[...same, { id: "5", text: "Bake it" }]}
        after={[...same, { id: "5", text: "Bake it long" }]}
        onlyChanges
      />,
    );
    expect(container.textContent).toContain("Bread");
    expect(container.textContent).toContain("Oven");
    expect(container.textContent).not.toContain("Dough");
    expect(container.textContent).not.toContain("Knead");
  });

  it("shows words that are gone from the end", () => {
    render(<Written text="Bake it" since="Bake it well" />);
    expect(words("del")).toEqual(["well"]);
  });

  it("says when nothing changed", () => {
    const parts = [{ id: "1", text: "Bake it" }];
    render(<ComparedText before={parts} after={parts} onlyChanges />);
    screen.getByText("Both versions have the same text.");
  });
});

describe("marked words", () => {
  it("takes the ones with the same words in front", () => {
    const text = "salt in the soup, salt in the bread";
    expect(findWords(text, { words: "salt", before: "soup," })?.start).toBe(18);
    expect(findWords(text, { words: "in  the", before: "gone" })?.start).toBe(
      5,
    );
    expect(findWords(text, { words: "sugar" })).toBeUndefined();
  });

  it("marks across formatting, and opens the comment", async () => {
    const user = userEvent.setup();
    const onMark = vi.fn();
    render(
      <DocumentParts
        parts={[{ id: "p", text: "Take **two big** jars" }]}
        marks={[{ id: "c1", partId: "p", words: "two big jars" }]}
        onMark={onMark}
      />,
    );
    expect(words("mark").join("")).toBe("two big jars");
    await user.click(screen.getByText("two big"));
    expect(onMark).toHaveBeenCalledWith("c1");
  });

  it("runs no code that stands in the text", () => {
    const { container } = render(
      <DocumentParts
        parts={[
          { id: "p", text: "<img src=x onerror=alert(1)> [x](javascript:a)" },
        ]}
        marks={[{ id: "c", partId: "p", words: "x" }]}
      />,
    );
    expect(container.querySelector("img, a, script")).toBeNull();
  });

  it("gives the chosen words with what stands in front", () => {
    const onChoose = vi.fn();
    render(
      <DocumentParts
        parts={[
          { id: "a", text: "One" },
          { id: "b", text: "salt and **more** salt" },
        ]}
        onChoose={onChoose}
      />,
    );
    const last = screen.getByText(/salt and/).lastChild as Text;
    window.getSelection()?.setBaseAndExtent(last, 1, last, 5);
    screen
      .getByText("One")
      .dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
    expect(onChoose).toHaveBeenCalledWith({
      partId: "b",
      words: "salt",
      before: "salt and more",
    });
    // Over two parts there is no place for a comment.
    onChoose.mockClear();
    const first = screen.getByText("One").firstChild as Text;
    window.getSelection()?.setBaseAndExtent(first, 0, last, 5);
    screen
      .getByText("One")
      .dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
    expect(onChoose).not.toHaveBeenCalled();
  });

  it("works with the keyboard alone", async () => {
    const user = userEvent.setup();
    const onChoose = vi.fn();
    render(
      <DocumentParts
        parts={[{ id: "a", text: "- Take jars" }]}
        onChoose={onChoose}
      />,
    );
    await user.tab();
    await user.keyboard("{Enter}");
    expect(onChoose).toHaveBeenCalledWith({
      partId: "a",
      words: "Take jars",
      before: "",
    });
  });
});

describe("SuggestedText", () => {
  it("shows who and why, and asks why not", async () => {
    const user = userEvent.setup();
    const onAccept = vi.fn();
    const onReject = vi.fn();
    render(
      <SuggestedText
        who="Sage"
        why="It burns"
        kind="change"
        was="ten minutes"
        text="five minutes"
        onAccept={onAccept}
        onReject={onReject}
      />,
    );
    screen.getByText("Sage suggests this · It burns");
    expect(words("ins")).toEqual(["five"]);
    await user.click(button("Accept"));
    expect(onAccept).toHaveBeenCalledOnce();
    await user.click(button("Reject"));
    const dialog = screen.getByRole("alertdialog", {
      name: "Reject this suggestion?",
    });
    await user.type(within(dialog).getByRole("textbox"), "We need ten");
    expect(onReject).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole("button", { name: "Reject" }));
    expect(onReject).toHaveBeenCalledWith("We need ten");
  });

  it("cannot be accepted when the text has changed, nor by a reader", () => {
    const { rerender } = render(
      <SuggestedText
        who="Sage"
        kind="remove"
        was="ten"
        outdated
        onAccept={() => {}}
        onReject={() => {}}
      />,
    );
    expect(screen.queryByRole("button", { name: "Accept" })).toBeNull();
    button("Reject");
    rerender(<SuggestedText who="Sage" kind="add" text="ten" />);
    expect(screen.queryByRole("button")).toBeNull();
  });
});

describe("DocumentEditor", () => {
  const editor = (
    onSave: (
      text: string,
      over?: SavedFirst,
    ) => Promise<SavedFirst | undefined>,
  ) => {
    const props = { onClose: vi.fn(), onDraftChange: vi.fn() };
    render(
      <DocumentEditor
        label="Bread"
        text="Bake it"
        onSave={onSave}
        {...props}
      />,
    );
    return { ...props, field: screen.getByRole("textbox", { name: "Bread" }) };
  };

  it("keeps the text when it cannot be saved, and tries again", async () => {
    const user = userEvent.setup();
    const onSave = vi
      .fn<() => Promise<undefined>>()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(undefined);
    const { field, onClose, onDraftChange } = editor(onSave);
    await user.type(field, " slowly");
    expect(onDraftChange).toHaveBeenLastCalledWith("Bake it slowly");
    await user.click(button("Save"));
    await screen.findByText(/This was not saved/);
    expect(field).toHaveValue("Bake it slowly");
    expect(onClose).not.toHaveBeenCalled();
    await user.click(button("Try again"));
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    expect(onSave).toHaveBeenLastCalledWith("Bake it slowly", undefined);
  });

  it("shows both versions when somebody else saved first", async () => {
    const user = userEvent.setup();
    const other = { text: "Bake it long", who: "Sage" };
    const onSave = vi
      .fn<
        (text: string, over?: SavedFirst) => Promise<SavedFirst | undefined>
      >()
      .mockResolvedValueOnce(other)
      .mockResolvedValueOnce(undefined);
    const { field, onClose } = editor(onSave);
    await user.type(field, " slowly");
    await user.click(button("Save"));
    await screen.findByText(/Sage saved another version first/);
    within(screen.getByRole("region", { name: "The saved version" })).getByText(
      "Bake it long",
    );
    expect(
      screen.getByRole("region", { name: "Your version" }).textContent,
    ).toContain("slowly");
    expect(field).toHaveValue("Bake it slowly");
    await user.click(button("Save my version"));
    expect(onSave).toHaveBeenLastCalledWith("Bake it slowly", other);
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  });

  it("asks before typed text is thrown away", async () => {
    const user = userEvent.setup();
    const { field, onClose } = editor(async () => undefined);
    await user.type(field, " slowly");
    await user.click(button("Cancel"));
    expect(onClose).not.toHaveBeenCalled();
    await user.click(button("Delete my text"));
    expect(onClose).toHaveBeenCalledOnce();
  });
});
