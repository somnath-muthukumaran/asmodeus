import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { useState } from "react";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  Board,
  type BoardColumn,
  ChatRows,
  CompareTable,
  CoverGrid,
  EntryCards,
  FilterConditions,
  type FilterConditionsCondition,
  type FilterConditionsField,
  Fold,
  History,
  LevelTable,
  LoadMore,
  PinnedScreen,
  PlaceList,
  RowList,
  type RowListGroup,
  ScreenPictures,
  ScreenTexts,
  TodoRows,
  Tree,
  type TreeNode,
  WorkGraph,
} from "./index.ts";

const button = (name: string | RegExp) => screen.getByRole("button", { name });
const long = "Compost".repeat(60);

const rows = (from: number, count: number) =>
  Array.from({ length: count }, (_, i) => ({
    id: `r${from + i}`,
    title: `Bed ${from + i}`,
  }));

describe("TodoRows", () => {
  it("counts what is done, and offers only what is left", () => {
    const water = <button type="button">Water</button>;
    render(
      <TodoRows
        label="This morning"
        rows={[
          { id: "a", title: "Water the leeks", done: true, action: water },
          { id: "b", title: "Rake", line: long, done: false, action: water },
          { id: "c", title: "Rest", done: false },
        ]}
      />,
    );
    const box = screen.getByRole("region", { name: "This morning" });
    expect(within(box).getByRole("status").textContent).toBe("1 of 3 done");
    expect(within(box).getAllByRole("button")).toHaveLength(1);
    const items = within(box).getAllByRole("listitem");
    expect(items.map((one) => one.getAttribute("aria-current"))).toEqual([
      null,
      "step",
      null,
    ]);
    expect(items[0]?.textContent).toContain("Done");
  });

  it("opens a done one again, and shows more when it is asked for", () => {
    const again = <button type="button">Open again</button>;
    const more = { label: "How to do it", content: <p>With a rake</p> };
    render(
      <TodoRows
        label="This morning"
        rows={[
          { id: "a", title: "Water", done: true, doneAction: again },
          { id: "b", title: "Rake", done: false, doneAction: again, more },
        ]}
      />,
    );
    expect(screen.getAllByRole("button")).toHaveLength(1);
    const text = screen.getByText("With a rake");
    expect(text.closest("details")?.open).toBe(false);
    fireEvent.click(screen.getByText("How to do it"));
    expect(text.closest("details")?.open).toBe(true);
  });
});

describe("RowList", () => {
  const groups: RowListGroup[] = [
    {
      id: "a",
      title: "North",
      flags: [{ tone: "you", word: "Needs you" }],
      rows: [
        {
          id: "r1",
          number: "B-1",
          title: "Leeks",
          cells: [
            <button key="x" type="button">
              Water
            </button>,
          ],
        },
        { id: "r2", title: "Kale" },
      ],
    },
    { id: "b", title: "East", rows: [{ id: "r3", title: "Peas" }] },
    { id: "c", title: "South", rows: [{ id: "r4", title: "Mint" }] },
  ];
  const list = (props: Partial<Parameters<typeof RowList>[0]> = {}) => (
    <RowList
      label="Beds"
      titleHeader="Bed"
      columns={[{ header: "Care", width: "8rem" }]}
      groups={groups}
      onOpen={() => {}}
      {...props}
    />
  );

  it("is entered once, moves with the arrows and opens with Enter", async () => {
    const user = userEvent.setup();
    const onOpen = vi.fn();
    render(list({ onOpen, defaultFolded: ["b"] }));
    await user.tab(); // the fold button of the first group
    await user.tab();
    expect(button("B-1 Leeks")).toHaveFocus();
    await user.keyboard("{ArrowDown}{ArrowDown}");
    // The folded group is passed over.
    expect(button("Mint")).toHaveFocus();
    await user.keyboard("{ArrowDown}{ArrowUp}{Enter}");
    expect(onOpen).toHaveBeenLastCalledWith("r2");
    await user.keyboard("{Home}");
    expect(button("B-1 Leeks")).toHaveFocus();
    await user.keyboard("{End}");
    expect(button("Mint")).toHaveFocus();
    expect(
      screen
        .getAllByRole("button")
        .filter((b) => b.dataset.row !== undefined)
        .map((b) => b.tabIndex),
    ).toEqual([-1, -1, 0]);
  });

  it("shows what goes on in a row, and heads only when asked", () => {
    const { rerender } = render(
      list({
        groups: [
          {
            id: "a",
            title: "Needs water",
            tone: "bad",
            rows: [
              {
                id: "r1",
                title: "Leeks",
                lead: "LE",
                aside: "North · Bed 4",
                status: { word: "Dry since Monday", tone: "bad" },
                marked: true,
                cells: ["Twice a day"],
              },
            ],
          },
        ],
      }),
    );
    button("Leeks");
    for (const text of ["LE", "North · Bed 4", "Dry since Monday", "Bed"])
      screen.getByText(text);
    rerender(<RowList label="Beds" groups={groups} onOpen={() => {}} />);
    expect(screen.queryByText("Bed")).toBeNull();
  });

  it("marks the row that is open beside it, and says so", () => {
    const { rerender } = render(list({ current: "r2" }));
    expect(button("Kale").getAttribute("aria-current")).toBe("true");
    expect(button("Peas").hasAttribute("aria-current")).toBe(false);
    expect(button("Kale").closest("li")?.className).toContain("current");
    rerender(list());
    expect(button("Kale").hasAttribute("aria-current")).toBe(false);
  });

  it("keeps inner buttons apart from opening the row", async () => {
    const user = userEvent.setup();
    const onOpen = vi.fn();
    render(list({ onOpen }));
    await user.click(button("Water"));
    expect(onOpen).not.toHaveBeenCalled();
  });

  it("folds, and tells the caller", async () => {
    const user = userEvent.setup();
    const onFoldedChange = vi.fn();
    render(list({ onFoldedChange }));
    const fold = button("North");
    expect(fold).toHaveAttribute("aria-expanded", "true");
    await user.click(fold);
    expect(onFoldedChange).toHaveBeenCalledWith(["a"]);
    expect(fold).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("button", { name: "Kale" })).toBeNull();
    expect(screen.getByText("Needs you")).toBeTruthy();
  });

  it("follows a folded state from outside", async () => {
    const user = userEvent.setup();
    render(list({ folded: ["a"] }));
    await user.click(button("North"));
    expect(screen.queryByRole("button", { name: "Kale" })).toBeNull();
  });

  it("draws a group without a title as a flat list", () => {
    render(
      list({
        defaultFolded: ["flat"],
        groups: [
          { id: "flat", line: "ignored", rows: [{ id: "r1", title: "Kale" }] },
        ],
      }),
    );
    expect(screen.queryByRole("heading")).toBeNull();
    expect(screen.queryByText("ignored")).toBeNull();
    // The only button opens the row: there is nothing to fold with.
    expect(screen.getAllByRole("button")).toEqual([button("Kale")]);
    expect(screen.getByRole("list", { name: "Beds" })).toBeTruthy();
  });

  it("moves between a headless group and a headed one", async () => {
    const user = userEvent.setup();
    render(
      list({
        groups: [
          { id: "flat", rows: [{ id: "r1", title: "Kale" }] },
          { id: "b", title: "East", rows: [{ id: "r2", title: "Peas" }] },
        ],
      }),
    );
    await user.tab();
    expect(button("Kale")).toHaveFocus();
    await user.keyboard("{ArrowDown}");
    expect(button("Peas")).toHaveFocus();
    await user.keyboard("{ArrowUp}");
    expect(button("Kale")).toHaveFocus();
  });

  it("says when a flat list is empty", () => {
    render(list({ groups: [{ id: "flat", empty: "No rows yet", rows: [] }] }));
    expect(screen.getByText("No rows yet")).toBeTruthy();
    expect(screen.queryByRole("heading")).toBeNull();
  });

  it("says when there is nothing", () => {
    render(list({ groups: [], empty: "No beds yet" }));
    expect(screen.getByText("No beds yet")).toBeTruthy();
  });

  it("holds one row, a long word and 500 rows", () => {
    const { rerender } = render(
      list({ groups: [{ id: "a", title: long, rows: rows(0, 1) }] }),
    );
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
    const before = performance.now();
    rerender(list({ groups: [{ id: "a", title: "All", rows: rows(0, 500) }] }));
    expect(screen.getAllByRole("listitem")).toHaveLength(500);
    expect(performance.now() - before).toBeLessThan(3000);
  });
});

describe("Board in lanes", () => {
  it("shows each card once, folds a lane and walks across columns", async () => {
    const card = (id: string, lane: string) => ({
      id,
      lane,
      title: `Card ${id}`,
    });
    const onOpen = vi.fn();
    render(
      <Board
        label="Plants"
        onOpen={onOpen}
        lanes={[
          { id: "n", title: "North", action: <a href="/n">Bed</a> },
          { id: "s", title: "South" },
        ]}
        columns={[
          {
            id: "1",
            title: "Seeds",
            empty: "",
            cards: [card("a", "n"), card("b", "s")],
          },
          { id: "2", title: "Soil", empty: "", cards: [card("c", "s")] },
        ]}
      />,
    );
    const user = userEvent.setup();
    expect(screen.getAllByRole("article")).toHaveLength(3);
    button("Card a").focus();
    await user.keyboard("{ArrowDown}{ArrowRight}{Enter}");
    expect(onOpen).toHaveBeenLastCalledWith("c");
    await user.click(button("South"));
    expect(screen.getAllByRole("article")).toHaveLength(1);
    expect(button("South").getAttribute("aria-expanded")).toBe("false");
    expect(button("Card a").tabIndex).toBe(0);
  });
});

describe("Board", () => {
  it("counts in a column what has no card there", () => {
    render(
      <Board
        label="Plants"
        columns={[
          {
            id: "a",
            title: "Seeds",
            empty: "3 more are coming",
            more: 3,
            cards: [],
          },
        ]}
        onOpen={() => {}}
      />,
    );
    const column = screen.getByRole("region", { name: "Seeds" });
    expect(column.textContent).toBe("Seeds33 more are coming");
  });

  const card = (id: string) => ({ id, title: `Card ${id}` });
  const columns: BoardColumn[] = [
    { id: "1", title: "Seeds", empty: "None", cards: [card("a"), card("b")] },
    { id: "2", title: "Pots", empty: "Nothing here", cards: [] },
    {
      id: "3",
      title: "Soil",
      empty: "None",
      cards: [
        {
          ...card("c"),
          line: { text: "Needs you: water", waiting: true },
          actions: <button type="button">Skip</button>,
        },
      ],
    },
  ];

  it("moves within and between columns and opens", async () => {
    const user = userEvent.setup();
    const onOpen = vi.fn();
    render(<Board label="Plants" columns={columns} onOpen={onOpen} />);
    await user.tab();
    expect(button("Card a")).toHaveFocus();
    await user.keyboard("{ArrowDown}");
    expect(button("Card b")).toHaveFocus();
    // Over the empty column, to the only card.
    await user.keyboard("{ArrowRight}");
    expect(button("Card c")).toHaveFocus();
    await user.keyboard("{ArrowRight}{Enter}");
    expect(onOpen).toHaveBeenLastCalledWith("c");
    await user.keyboard("{ArrowLeft}");
    expect(button("Card a")).toHaveFocus();
    await user.click(button("Skip"));
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it("names columns with their count and empty text", () => {
    render(<Board label="Plants" columns={columns} onOpen={() => {}} />);
    expect(screen.getByRole("region", { name: "Pots" }).textContent).toBe(
      "Pots0Nothing here",
    );
    expect(screen.getByText("Needs you: water")).toBeTruthy();
  });

  it("holds 500 cards", () => {
    const before = performance.now();
    render(
      <Board
        label="Plants"
        onOpen={() => {}}
        columns={[
          {
            id: "1",
            title: long,
            empty: "",
            cards: Array.from({ length: 500 }, (_, i) => card(`${i}`)),
          },
        ]}
      />,
    );
    expect(screen.getAllByRole("listitem")).toHaveLength(500);
    expect(performance.now() - before).toBeLessThan(3000);
  });
});

describe("Fold", () => {
  it("holds its own state", async () => {
    const user = userEvent.setup();
    render(
      <Fold title="Tools" count={{ count: 2, label: "2 tools" }} line="Shed">
        Spade
      </Fold>,
    );
    expect(screen.queryByText("Spade")).toBeNull();
    button("Tools").focus();
    await user.keyboard("{Enter}");
    expect(screen.getByText("Spade")).toBeTruthy();
    expect(screen.getByText("2 tools")).toBeTruthy();
  });

  it("follows the caller", async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn();
    render(
      <Fold title="Tools" open={false} onOpenChange={onOpenChange}>
        Spade
      </Fold>,
    );
    await user.click(button("Tools"));
    expect(onOpenChange).toHaveBeenCalledWith(true);
    expect(screen.queryByText("Spade")).toBeNull();
  });
});

describe("Tree", () => {
  const nodes: TreeNode[] = [
    {
      id: "f",
      label: "Fruit",
      children: [
        { id: "p", label: "Plums", word: "Ripe", tone: "good" },
        { id: "q", label: "Quince" },
      ],
    },
    { id: "h", label: "Herbs", children: [] },
    { id: "s", label: "Shed" },
  ];
  const item = (name: RegExp) => screen.getByRole("treeitem", { name });

  it("reads the numbers of an entry as words, and shows its second line", () => {
    render(
      <Tree
        label="Garden"
        onSelect={() => {}}
        nodes={[
          {
            id: "f",
            label: "Fruit",
            note: "…plums…",
            count: { all: 4, look: 1, said: "4 trees, 1 needs a look" },
          },
        ]}
      />,
    );
    expect(
      item(/^Fruit …plums… ?, 4 trees, 1 needs a look$/).textContent,
    ).toContain("14");
  });

  it("behaves like a tree with the keyboard", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    const onOpenChange = vi.fn();
    render(
      <Tree
        label="Garden"
        nodes={nodes}
        onSelect={onSelect}
        onOpenChange={onOpenChange}
      />,
    );
    await user.tab();
    expect(item(/^Fruit/)).toHaveFocus();
    await user.keyboard("{ArrowRight}");
    expect(onOpenChange).toHaveBeenLastCalledWith(["f"]);
    expect(item(/^Fruit/)).toHaveAttribute("aria-expanded", "true");
    await user.keyboard("{ArrowRight}");
    expect(item(/^Plums/)).toHaveFocus();
    expect(item(/^Plums/).textContent).toContain("Ripe");
    await user.keyboard("{ArrowDown}{ArrowDown}");
    expect(item(/^Herbs/)).toHaveFocus();
    await user.keyboard("{End}");
    expect(item(/^Shed/)).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(onSelect).toHaveBeenLastCalledWith("s");
    await user.keyboard("{Home}{ArrowDown}{ArrowLeft}");
    expect(item(/^Fruit/)).toHaveFocus();
    await user.keyboard("{ArrowLeft}");
    expect(item(/^Fruit/)).toHaveAttribute("aria-expanded", "false");
    await user.tab();
    expect(document.activeElement).toBe(document.body);
  });

  it("starts on the current entry and takes a press", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    render(
      <Tree
        label="Garden"
        nodes={nodes}
        open={["f"]}
        current="q"
        onSelect={onSelect}
      />,
    );
    await user.tab();
    expect(item(/^Quince/)).toHaveFocus();
    expect(item(/^Quince/)).toHaveAttribute("aria-current", "page");
    await user.click(screen.getByText("Plums"));
    expect(onSelect).toHaveBeenCalledWith("p");
  });

  it("says when empty and holds 500 entries", () => {
    const { rerender } = render(
      <Tree label="Garden" nodes={[]} onSelect={() => {}} empty="No entries" />,
    );
    expect(screen.getByText("No entries")).toBeTruthy();
    const before = performance.now();
    rerender(
      <Tree
        label="Garden"
        onSelect={() => {}}
        nodes={Array.from({ length: 500 }, (_, i) => ({
          id: `${i}`,
          label: i ? `Entry ${i}` : long,
        }))}
      />,
    );
    expect(screen.getAllByRole("treeitem")).toHaveLength(500);
    expect(performance.now() - before).toBeLessThan(3000);
  });
});

describe("CompareTable", () => {
  const options = [
    { id: "a", name: "Clay pot" },
    { id: "b", name: "Tin pot" },
  ];

  it("names the chosen column in words and groups rows", () => {
    render(
      <CompareTable
        label="Pots"
        options={options}
        chosen="b"
        groups={[
          {
            title: "Care",
            rows: [
              {
                id: "w",
                name: "Water",
                cells: [
                  "Often",
                  <button key="b" type="button">
                    Set
                  </button>,
                ],
              },
            ],
          },
        ]}
      />,
    );
    expect(screen.getByRole("region", { name: "Pots" }).tabIndex).toBe(0);
    expect(
      screen.getByRole("columnheader", { name: /Tin pot/ }).textContent,
    ).toBe("Tin potChosen");
    expect(screen.getByRole("rowheader", { name: "Water" })).toBeTruthy();
    expect(screen.getByRole("columnheader", { name: "Care" })).toBeTruthy();
    expect(button("Set")).toBeTruthy();
  });

  it("says when empty and holds 500 rows", () => {
    const { rerender } = render(
      <CompareTable label="Pots" options={[]} groups={[]} />,
    );
    expect(screen.getByText("Nothing to compare")).toBeTruthy();
    rerender(
      <CompareTable
        label="Pots"
        options={options}
        groups={[
          {
            rows: Array.from({ length: 500 }, (_, i) => ({
              id: `${i}`,
              name: `Trait ${i}`,
              cells: [long, "No"],
            })),
          },
        ]}
      />,
    );
    expect(screen.getAllByRole("row")).toHaveLength(501);
  });
});

describe("CoverGrid", () => {
  const items = [
    { id: "x", name: "Net" },
    { id: "y", name: "Fence" },
  ];

  it("marks what is covered and names what nothing covers", () => {
    render(
      <CoverGrid
        label="Protection"
        pointsHeader="Plant"
        items={items}
        points={[
          { id: "1", name: "Kale", by: ["x"] },
          { id: "2", name: "Peas", by: [] },
        ]}
      />,
    );
    const row = (name: RegExp) => screen.getByRole("row", { name }).textContent;
    expect(row(/Kale/)).toBe("KaleCovers");
    expect(row(/Peas/)).toBe("PeasNothing covers this");
    expect(
      screen.getByRole("columnheader", { name: /Fence/ }).textContent,
    ).toBe("FenceCovers nothing");
  });

  it("says when empty and holds 500 points", () => {
    const { rerender } = render(
      <CoverGrid label="P" pointsHeader="Plant" points={[]} items={[]} />,
    );
    expect(screen.getByText("Nothing to cover")).toBeTruthy();
    rerender(
      <CoverGrid
        label="P"
        pointsHeader="Plant"
        items={items}
        points={Array.from({ length: 500 }, (_, i) => ({
          id: `${i}`,
          name: `Plant ${i}`,
          by: ["x"],
        }))}
      />,
    );
    expect(screen.getAllByRole("row")).toHaveLength(501);
  });
});

describe("FilterConditions", () => {
  const fields: FilterConditionsField[] = [
    {
      id: "soil",
      label: "Soil",
      operators: [
        { id: "is", label: "is" },
        { id: "not", label: "is not" },
      ],
      values: [
        { id: "sand", label: "Sandy" },
        { id: "clay", label: "Heavy" },
      ],
    },
    {
      id: "name",
      label: "Name",
      operators: [{ id: "has", label: "contains" }],
    },
  ];

  function Held({ spy }: { spy: (c: FilterConditionsCondition[]) => void }) {
    const [conditions, set] = useState<FilterConditionsCondition[]>([]);
    return (
      <FilterConditions
        label="Filters"
        fields={fields}
        conditions={conditions}
        onChange={(next) => {
          spy(next);
          set(next);
        }}
      />
    );
  }
  const box = (name: string) => screen.getByRole("combobox", { name });

  it("adds, changes, removes and clears, and keeps the focus", async () => {
    const user = userEvent.setup();
    const spy = vi.fn();
    render(<Held spy={spy} />);
    expect(screen.getByText("No filter")).toBeTruthy();
    button("Add filter").focus();
    await user.keyboard("{Enter}");
    expect(box("Field 1")).toHaveFocus();
    await user.selectOptions(box("Value 1"), "clay");
    await user.click(button("Add filter"));
    await user.selectOptions(box("Field 2"), "name");
    await user.type(screen.getByRole("textbox", { name: "Value 2" }), "ka");
    expect(spy).toHaveBeenLastCalledWith([
      { field: "soil", operator: "is", value: "clay" },
      { field: "name", operator: "has", value: "ka" },
    ]);
    await user.click(button("Add filter"));
    await user.click(button("Remove filter 2"));
    // The one that moved up.
    expect(button("Remove filter 2")).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(button("Remove filter 1")).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(button("Add filter")).toHaveFocus();
    await user.click(button("Add filter"));
    await user.click(button("Clear all"));
    expect(button("Add filter")).toHaveFocus();
    expect(spy).toHaveBeenLastCalledWith([]);
  });

  it("is read in words when view only", () => {
    render(
      <FilterConditions
        label="Filters"
        fields={fields}
        conditions={[{ field: "soil", operator: "not", value: "sand" }]}
        onChange={() => {}}
        readOnly
      />,
    );
    expect(screen.getByText("Soil is not Sandy")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("cannot add without fields", () => {
    render(
      <FilterConditions
        label="Filters"
        fields={[]}
        conditions={[]}
        onChange={() => {}}
      />,
    );
    expect(button("Add filter")).toBeDisabled();
  });
});

describe("LoadMore", () => {
  it("says how many of how many, and keeps the focus to the end", async () => {
    const user = userEvent.setup();
    function Held() {
      const [shown, set] = useState(10);
      return (
        <LoadMore shown={shown} total={25} onLoadMore={() => set(shown + 10)} />
      );
    }
    render(<Held />);
    expect(screen.getByRole("status").textContent).toBe("10 of 25 shown");
    button("Load more").focus();
    await user.keyboard("{Enter}");
    expect(button("Load more")).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByRole("status")).toHaveFocus();
  });

  it("shows busy and error", async () => {
    const user = userEvent.setup();
    const onLoadMore = vi.fn();
    const { rerender } = render(
      <LoadMore shown={1} total={2} onLoadMore={onLoadMore} busy />,
    );
    await user.click(button("Loading"));
    expect(onLoadMore).not.toHaveBeenCalled();
    rerender(
      <LoadMore
        shown={1}
        total={2}
        onLoadMore={onLoadMore}
        error="The list did not load."
      />,
    );
    expect(screen.getByRole("alert").textContent).toBe(
      "The list did not load.",
    );
    await user.click(button("Try again"));
    expect(onLoadMore).toHaveBeenCalledOnce();
  });
});

describe("EntryCards", () => {
  const card = (id: string, more = {}) => ({
    id,
    kind: "Letter",
    title: `About ${id}`,
    ...more,
  });
  const groups = [
    {
      id: "a",
      title: "To answer",
      cards: [
        card("well", {
          age: "3 h",
          text: [{ text: "First", waiting: true }, { text: "Second" }],
          status: { tone: "you", word: "Asked" },
          item: "Well house",
        }),
        card("hose"),
      ],
    },
    { id: "b", title: "News", note: "1 digging", cards: [card("bed")] },
  ] as const;
  const show = (current?: string) => {
    const onOpen = vi.fn();
    render(
      <EntryCards
        label="Letters"
        groups={groups.map((g) => ({ ...g, cards: [...g.cards] }))}
        current={current}
        onOpen={onOpen}
      />,
    );
    return onOpen;
  };

  it("reads a card as one button, in groups with their number", () => {
    show();
    const first = screen.getByRole("region", { name: "To answer" });
    expect(first.textContent).toMatch(/^To answer2/);
    expect(within(first).getAllByRole("button")[0]?.textContent).toMatch(
      /Letter 3 h About well First\s+Second.*Asked.*Well house/,
    );
    expect(screen.getByRole("region", { name: "News" }).textContent).toMatch(
      "1 digging",
    );
  });

  it("is one stop for Tab, and the arrows go through all groups", async () => {
    const user = userEvent.setup();
    const onOpen = show("hose");
    const at = (name: RegExp) => screen.getByRole("button", { name });
    expect(at(/hose/)).toHaveAttribute("aria-current", "true");
    await user.tab();
    expect(at(/hose/)).toHaveFocus();
    await user.keyboard("{ArrowDown}");
    expect(at(/bed/)).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(onOpen).toHaveBeenCalledWith("bed");
    await user.keyboard("{Home}");
    expect(at(/well/)).toHaveFocus();
    await user.tab();
    expect(document.body).toHaveFocus();
  });
});

describe("ChatRows", () => {
  it("opens a chat and takes one off, each with its own button", async () => {
    const onOpen = vi.fn();
    const onPress = vi.fn();
    render(
      <ChatRows
        label="Talks"
        rows={[
          { id: "a", title: "Beans", line: "Two rows", when: "2 h", onOpen },
          {
            id: "b",
            title: "Peas",
            when: "now",
            onOpen,
            remove: { label: "Delete Peas", onPress },
          },
        ]}
      />,
    );
    await userEvent.click(button(/^Beans/));
    expect(onOpen).toHaveBeenCalledTimes(1);
    await userEvent.click(button("Delete Peas"));
    expect(onPress).toHaveBeenCalledTimes(1);
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button", { name: "Delete Beans" })).toBeNull();
  });

  it("says when there is none", () => {
    render(<ChatRows label="Talks" rows={[]} empty="No talks yet." />);
    expect(screen.getByText("No talks yet.")).toBeDefined();
  });
});

describe("the place list", () => {
  it("shows places below each other, with what is new and said", async () => {
    const said: string[] = [];
    render(
      <PlaceList
        title="Next spring"
        current="pond"
        onComment={(id) => said.push(id)}
        places={[
          {
            id: "garden",
            name: "Garden",
            places: [
              {
                id: "pond",
                name: "Pond",
                note: "Frogs eat the snails",
                flag: { tone: "good", word: "New" },
                comments: 2,
              },
            ],
          },
        ]}
      />,
    );
    const garden = screen.getByText("Garden").closest("li") as HTMLElement;
    for (const words of ["Pond", "Frogs eat the snails", "New"])
      within(garden).getByText(words);
    const pond = button("Comment on Pond, 2 so far");
    expect(pond.getAttribute("aria-pressed")).toBe("true");
    await userEvent.click(button("Comment on Garden"));
    expect(said).toEqual(["garden"]);
  });

  it("says when there is none, and offers no comment where none is wanted", () => {
    render(<PlaceList title="Today" places={[]} empty="No places yet." />);
    screen.getByText("No places yet.");
    cleanup();
    render(<PlaceList title="Today" places={[{ id: "a", name: "Shed" }]} />);
    expect(screen.queryByRole("button")).toBeNull();
  });
});

describe("screen pictures", () => {
  it("shows each screen in a frame that runs nothing, and opens it", async () => {
    const onOpen = vi.fn();
    const { container } = render(
      <ScreenPictures
        label="Drawings"
        onOpen={onOpen}
        pictures={[
          {
            id: "a",
            name: "Door",
            address: "http://127.0.0.1/shown/1",
            state: { tone: "good", word: "Agreed" },
          },
          { id: "b", name: "Roof", state: { tone: "quiet", word: "Empty" } },
        ]}
      />,
    );
    const frames = container.querySelectorAll("iframe");
    expect(frames).toHaveLength(1);
    expect(frames[0]?.getAttribute("sandbox")).toBe("");
    expect(frames[0]?.tabIndex).toBe(-1);
    await userEvent.click(
      screen.getByRole("button", { name: "Open Roof. Empty" }),
    );
    expect(onOpen).toHaveBeenCalledWith("b");
  });
});

describe("PinnedScreen", () => {
  it("shows a closed frame with pins, and a new pin moves with the keys", async () => {
    const onChoose = vi.fn();
    const onPlace = vi.fn();
    const { container } = render(
      <PinnedScreen
        label="Door"
        address="http://127.0.0.1/shown/1"
        pins={[{ id: "a", sign: "1", label: "Note 1", x: 640, y: 400 }]}
        onChoose={onChoose}
        placing={{ x: 10, y: 200 }}
        onPlace={onPlace}
        placingLabel="New note"
      />,
    );
    expect(container.querySelector("iframe")?.getAttribute("sandbox")).toBe("");
    const pin = screen.getByRole("button", { name: "Note 1" });
    expect(pin.style.left).toBe("50%");
    expect(pin.style.top).toBe("50%");
    await userEvent.click(pin);
    expect(onChoose).toHaveBeenCalledWith("a");
    screen.getByRole("button", { name: "New note" }).focus();
    await userEvent.keyboard("{ArrowLeft}{ArrowDown}");
    expect(onPlace.mock.calls).toEqual([
      [{ x: 0, y: 200 }],
      [{ x: 10, y: 220 }],
    ]);
  });

  it("says that there is no drawing", () => {
    const { container } = render(<PinnedScreen label="Roof" empty="Nothing" />);
    expect(container.querySelector("iframe")).toBeNull();
    expect(screen.getByText("Nothing")).toBeTruthy();
  });
});

describe("ScreenTexts", () => {
  const box = { x: 128, y: 80, width: 256, height: 40 } as DOMRect;
  // The frame has classes of its own, and here none that measures.
  const inFrame = Object.getOwnPropertyDescriptor(
    HTMLIFrameElement.prototype,
    "contentDocument",
  ) as PropertyDescriptor;
  beforeAll(() => {
    Object.defineProperty(HTMLIFrameElement.prototype, "contentDocument", {
      configurable: true,
      get() {
        const page: Document | null = inFrame.get?.call(this);
        const own = page?.defaultView as typeof globalThis | null | undefined;
        if (own) own.Range.prototype.getBoundingClientRect = () => box;
        return page;
      },
    });
  });
  afterAll(() => {
    Object.defineProperty(
      HTMLIFrameElement.prototype,
      "contentDocument",
      inFrame,
    );
  });
  const html =
    "<title>Save</title><h1 onclick='run()'>Save</h1><script>run()</script><a href='javascript:run()'>Save</a><img src='https://example.test/x'><p> Fish &amp;\n chips </p>";

  it("runs and fetches nothing, and places a button on each text", () => {
    const { container } = render(
      <ScreenTexts
        label="Door"
        html={html}
        changed={[{ text: "Save", nth: 1 }]}
      />,
    );
    const frame = container.querySelector("iframe") as HTMLIFrameElement;
    expect(frame.getAttribute("sandbox")).toBe("allow-same-origin");
    const inside = frame.contentDocument?.documentElement.outerHTML ?? "";
    expect(inside).toContain("chips");
    expect(inside).not.toMatch(/script|onclick|example|title/);
    expect(
      screen
        .getAllByRole("button")
        .map((one) => one.getAttribute("aria-label")),
    ).toEqual(["Save", "Save, Changed", "Fish & chips"]);
    expect(button("Save").style.left).toBe("10%");
    expect(button("Save").style.top).toBe("10%");
  });

  it("changes the chosen text in its place, and Escape leaves it", async () => {
    const onChange = vi.fn();
    const onPoint = vi.fn();
    function Page() {
      const [chosen, setChosen] = useState<{ text: string; nth: number }>();
      return (
        <ScreenTexts
          label="Door"
          html={html}
          chosen={chosen}
          onChoose={setChosen}
          onChange={onChange}
          onPoint={onPoint}
        />
      );
    }
    render(<Page />);
    await userEvent.click(button("Fish & chips"));
    await userEvent.click(button("Ask about this"));
    expect(onPoint).toHaveBeenCalledWith(
      expect.objectContaining({ text: "Fish & chips", nth: 0 }),
    );
    await userEvent.click(button("Edit text"));
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("textbox")).toBeNull();
    await userEvent.click(button("Edit text"));
    await userEvent.clear(screen.getByRole("textbox"));
    await userEvent.keyboard("Soup{Enter}");
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0]?.[1]).toBe("Soup");
    await userEvent.dblClick(
      screen.getAllByRole("button", { name: "Save" })[1] as Element,
    );
    expect(screen.getByRole<HTMLTextAreaElement>("textbox").value).toBe("Save");
  });
});

describe("WorkGraph", () => {
  const boxes = {
    dig: { id: "dig", name: "Dig the bed", note: "Done", tone: "good" },
    sow: { id: "sow", name: "Sow", note: "Waits for Dig the bed", idle: true },
    fence: { id: "fence", name: "Fence", note: "Stuck", tone: "bad" },
  } as const;

  it("draws what waits for what, and opens a box", async () => {
    const onSelect = vi.fn();
    const { container } = render(
      <WorkGraph
        label="The garden"
        columns={[
          { title: "Step 1", boxes: [boxes.dig, boxes.fence] },
          { title: "Step 2", boxes: [boxes.sow] },
        ]}
        lines={[
          { from: "dig", to: "sow" },
          { from: "fence", to: "sow", bad: true },
          { from: "nobody", to: "sow" },
        ]}
        current="sow"
        onSelect={onSelect}
      />,
    );
    screen.getByRole("region", { name: "The garden" });
    expect(container.querySelectorAll("path")).toHaveLength(2);
    const sow = screen.getByRole("button", {
      name: "Sow Waits for Dig the bed",
    });
    expect(sow.getAttribute("aria-pressed")).toBe("true");
    // Between the two that it waits for.
    const top = (name: RegExp) =>
      Number.parseFloat(screen.getByRole("button", { name }).style.top);
    expect(top(/^Sow/)).toBe((top(/^Dig/) + top(/^Fence/)) / 2);
    await userEvent.tab();
    await userEvent.keyboard("{Enter}");
    expect(onSelect).toHaveBeenCalledWith("dig");
  });
});

describe("History", () => {
  it("reads as a sentence and opens with the keyboard", async () => {
    render(
      <History
        days={[
          {
            id: "1",
            heading: "Today, 5 May",
            rows: [
              {
                id: "a",
                person: "Ada Moss",
                who: "You",
                text: "moved the pond",
                place: "North bed",
                time: "09:40",
                content: "It was too close to the fence.",
              },
            ],
          },
        ]}
      />,
    );
    const day = screen.getByRole("region", { name: "Today, 5 May" });
    const row = within(day).getByRole("button", {
      name: /You moved the pond North bed 09:40$/,
    });
    expect(row.getAttribute("aria-expanded")).toBe("false");
    await userEvent.tab();
    await userEvent.keyboard("{Enter}");
    expect(row.getAttribute("aria-expanded")).toBe("true");
    screen.getByText("It was too close to the fence.");
  });
});

describe("LevelTable", () => {
  const three = [
    { value: "off", label: "Off", strength: "none" as const },
    { value: "view", label: "View", strength: "some" as const },
    { value: "edit", label: "Edit", strength: "full" as const },
  ];
  const two = [
    { value: "off", label: "Off", strength: "none" as const },
    { value: "on", label: "On", strength: "full" as const },
  ];
  const table = (onChange: (...of: string[]) => void) =>
    render(
      <LevelTable
        label="Keys"
        titleHeader="Key"
        columns={[
          { id: "a", name: "Ann" },
          { id: "b", name: "Bo" },
          { id: "c", name: "Cy" },
        ]}
        groups={[
          {
            id: "g",
            title: "Garden",
            rows: [
              {
                id: "beds",
                name: "Beds",
                levels: three,
                cells: [
                  { value: "view" },
                  { value: "off", disabled: true },
                  { value: "edit", changed: true },
                ],
              },
              {
                id: "gate",
                name: "Gate",
                levels: two,
                cells: [{ value: "off" }, { value: "on" }, { value: "on" }],
              },
            ],
          },
        ]}
        onChange={onChange}
      />,
    );

  it("switches two levels, and offers more in a menu", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    table(onChange);
    const gate = screen.getByRole("switch", { name: "Ann, Gate" });
    expect(gate).not.toBeChecked();
    await user.click(gate);
    expect(onChange).toHaveBeenLastCalledWith("gate", "a", "on");
    await user.click(screen.getByRole("button", { name: "Ann, Beds: View" }));
    expect(screen.getByRole("menuitemradio", { name: "View" })).toBeChecked();
    await user.click(screen.getByRole("menuitemradio", { name: "Edit" }));
    expect(onChange).toHaveBeenLastCalledWith("beds", "a", "edit");
    screen.getByRole("button", {
      name: "Cy, Beds: Edit, changed from the default",
    });
  });

  it("is one stop for Tab, and the arrows go past what is locked", async () => {
    const user = userEvent.setup();
    table(() => {});
    await user.tab();
    expect(
      screen.getByRole("button", { name: "Ann, Beds: View" }),
    ).toHaveFocus();
    await user.keyboard("{ArrowRight}");
    const last = screen.getByRole("button", { name: /^Cy, Beds/ });
    expect(last).toHaveFocus();
    await user.keyboard("{ArrowDown}{ArrowLeft}");
    expect(screen.getByRole("switch", { name: "Bo, Gate" })).toHaveFocus();
    await user.tab();
    expect(document.body).toHaveFocus();
  });
});
