import { render, screen, waitFor, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import {
  type Answer,
  CheckList,
  DecisionCard,
  type DecisionCardProps,
  type DecisionState,
  GateRow,
  HowTo,
  LogLine,
  LogLines,
  Meter,
  MeterPart,
  NowCard,
  PartProgress,
  PreviewRows,
  PriceLimit,
  ReadyList,
  RunView,
  Signers,
} from "./index.ts";

const yes = vi.fn();
const no = vi.fn();
const later = vi.fn();
const card: DecisionCardProps = {
  kind: "Planting",
  question: "Beans in the long bed?",
  yes: { label: "Plant", after: "They go in today.", onPress: yes },
  no: { label: "Change", after: "A new plan comes.", onPress: no },
  offers: [{ id: "o", label: "Wait", line: "Ask next week.", onChoose: later }],
};

const button = (name: string) => screen.getByRole("button", { name });

describe("meter", () => {
  it("opens what it is made of with the keyboard", async () => {
    render(
      <Meter value={1} most={12} text="1 of 12 beds" label="Beds">
        <MeterPart
          heading="In use"
          rows={[{ name: "North", value: "1" }]}
          note="At most 12."
        />
      </Meter>,
    );
    const user = userEvent.setup();
    await user.tab();
    await user.keyboard("{Enter}");
    const open = within(screen.getByRole("dialog", { name: "Beds" }));
    open.getByRole("heading", { name: "In use" });
    open.getByText("North");
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(button("1 of 12 beds")).toHaveFocus();
  });
});

describe("how to", () => {
  it("copies the command of a step", async () => {
    const onCopy = vi.fn();
    render(
      <HowTo
        label="Water the beds"
        steps={[{ text: "Open the tap." }, { text: "Say.", command: "a\nb" }]}
        onCopy={onCopy}
      />,
    );
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    await userEvent.setup().click(button("Copy: a"));
    expect(onCopy).toHaveBeenCalledWith("a\nb");
  });
});

describe("what it needs now", () => {
  it("names itself, its rows and what can be done", () => {
    render(
      <NowCard
        kind="Late"
        busy
        title="Two loaves are late"
        text="The oven is cold."
        aside="The baker decides"
        rows={[{ id: "a", title: "Rye", line: "Rests" }]}
        actions={<button type="button">Heat it</button>}
      />,
    );
    const card = screen.getByRole("region", { name: "Two loaves are late" });
    expect(card.textContent).toContain("The oven is cold.");
    expect(screen.getAllByRole("listitem")[0]?.textContent).toBe("RyeRests");
    button("Heat it");
  });
});

describe("decision card", () => {
  it("is answered with the keyboard alone, and says what follows", async () => {
    render(<DecisionCard {...card} />);
    const user = userEvent.setup();
    screen.getByRole("article", { name: "Beans in the long bed?" });
    await user.tab();
    expect(button("Wait")).toHaveFocus();
    expect(button("Wait")).toHaveAccessibleDescription("Ask next week.");
    await user.keyboard("{Enter}");
    await user.tab();
    expect(button("Plant")).toHaveAccessibleDescription("They go in today.");
    await user.keyboard("{Enter}");
    await user.tab();
    await user.keyboard(" ");
    expect([later, yes, no].map((f) => f.mock.calls.length)).toEqual([1, 1, 1]);
  });

  it("keeps the focus on an answer when the yes becomes possible", () => {
    const plant = card.yes as Answer;
    const view = render(
      <DecisionCard {...card} yes={{ ...plant, disabled: true }} />,
    );
    expect((button("Plant") as HTMLButtonElement).disabled).toBe(true);
    button("Change").focus();
    view.rerender(<DecisionCard {...card} />);
    expect((button("Plant") as HTMLButtonElement).disabled).toBe(false);
    expect(document.activeElement).toBe(button("Change"));
  });

  it("keeps the focus while busy and moves it to what happened", async () => {
    const press = vi.fn();
    function Live() {
      const [state, setState] = useState<DecisionState>({ kind: "open" });
      return (
        <>
          <DecisionCard
            {...card}
            state={state}
            yes={{
              label: "Plant",
              after: "Today.",
              onPress: () => {
                press();
                setState({ kind: "busy" });
              },
            }}
          />
          <button
            type="button"
            onPointerDown={(event) => event.preventDefault()}
            onClick={() => setState({ kind: "done", text: "Planted." })}
          >
            finish
          </button>
        </>
      );
    }
    render(<Live />);
    const user = userEvent.setup();
    await user.click(button("Plant"));
    await user.click(button("Plant"));
    expect(press).toHaveBeenCalledTimes(1);
    expect(button("Plant")).toHaveFocus();
    expect(button("Plant")).toHaveAttribute("aria-busy", "true");
    expect(button("Change")).toBeDisabled();
    await user.click(button("finish"));
    expect(screen.getByRole("status")).toHaveFocus();
    expect(screen.getByRole("status").textContent).toBe("DonePlanted.");
    expect(screen.queryByRole("button", { name: "Plant" })).toBeNull();
  });

  it("takes no answer when busy from somewhere else", async () => {
    const put = vi.fn();
    const chosen = vi.fn();
    const answered = vi.fn();
    render(
      <DecisionCard
        {...card}
        yes={{ label: "Plant", after: "Today.", onPress: answered }}
        no={{ label: "Change", after: "Later.", onPress: answered }}
        offers={[{ id: "o", label: "Wait", line: "A week.", onChoose: chosen }]}
        more={[{ label: "Put off", onSelect: put }]}
        state={{ kind: "busy" }}
      />,
    );
    const user = userEvent.setup();
    for (const name of ["Plant", "Change", "Wait", "More"]) {
      expect(button(name)).toBeDisabled();
      await user.click(button(name));
      button(name).focus();
      await user.keyboard("{Enter}");
    }
    expect(screen.queryByRole("menu")).toBeNull();
    expect(screen.getByRole("status").textContent).toBe("Working");
    for (const f of [put, chosen, answered]) {
      expect(f).not.toHaveBeenCalled();
    }
  });

  it.each([
    ["signed", "Waiting for others"],
    ["done", "Done"],
    ["sentBack", "Sent back"],
    ["stale", "No longer valid"],
    ["view", "View only"],
  ] as const)("has a word and no answers when %s", (kind, word) => {
    render(
      <DecisionCard
        {...card}
        state={{ kind, text: "Why.", changes: ["Shorter bed"] }}
      />,
    );
    expect(screen.getByRole("status").textContent).toBe(
      `${word}Why.Shorter bed`,
    );
    expect(screen.queryAllByRole("button")).toHaveLength(0);
  });

  it("passes on what is typed into the note", async () => {
    const onValueChange = vi.fn();
    render(
      <DecisionCard
        {...card}
        note={{ label: "Note", value: "", onValueChange }}
      />,
    );
    await userEvent.type(screen.getByRole("textbox", { name: "Note" }), "a");
    expect(onValueChange).toHaveBeenCalledWith("a");
  });

  it("keeps the note but not the answers offline", () => {
    render(
      <DecisionCard
        {...card}
        note={{ label: "Note", value: "", onValueChange: () => {} }}
        state={{ kind: "offline", text: "Later." }}
      />,
    );
    screen.getByText("Waiting for a connection");
    screen.getByRole("textbox", { name: "Note" });
    for (const name of ["Plant", "Change", "Wait"]) {
      expect(button(name)).toBeDisabled();
    }
  });

  it("opens further answers in a menu", async () => {
    const put = vi.fn();
    render(
      <DecisionCard {...card} more={[{ label: "Put off", onSelect: put }]} />,
    );
    const user = userEvent.setup();
    button("More").focus();
    await user.keyboard("{Enter}");
    await user.keyboard("{Enter}");
    expect(put).toHaveBeenCalled();
  });
});

describe("smaller parts", () => {
  it("says each step and marks the current one", () => {
    render(
      <GateRow
        steps={[
          { id: "a", label: "Soil", state: "done", word: "finished" },
          { id: "b", label: "Seeds", state: "now", word: "going on" },
        ]}
      />,
    );
    const items = screen.getAllByRole("listitem");
    expect(items.map((i) => i.textContent)).toEqual([
      "Soil, finished",
      "Seeds, going on",
    ]);
    expect(items[1]).toHaveAttribute("aria-current", "step");
  });

  it("says ready and not ready in words", () => {
    render(
      <ReadyList
        items={[
          { id: "a", text: "Dug" },
          { id: "b", text: "Seeds", reason: "none left" },
        ]}
      />,
    );
    expect(screen.getAllByRole("listitem").map((i) => i.textContent)).toEqual([
      "Ready: Dug",
      "Seeds · Not ready because none left",
    ]);
  });

  it("lists who signed with a word each", () => {
    render(
      <Signers
        people={[
          {
            id: "a",
            name: "Ada",
            role: "Grower",
            state: "waits",
            word: "not yet",
          },
        ]}
        summary="0 of 1"
      />,
    );
    expect(screen.getByRole("listitem").textContent).toContain("Grower");
    screen.getByText("not yet");
    screen.getByText("0 of 1");
  });

  it("opens a preview row by its name, and says when there is none", async () => {
    const open = vi.fn();
    const { rerender } = render(
      <PreviewRows
        label="Beds"
        rows={[
          { id: "a", label: "Long", open: { label: "Look", onOpen: open } },
        ]}
      />,
    );
    await userEvent.click(button("Look: Long"));
    expect(open).toHaveBeenCalled();
    rerender(<PreviewRows label="Beds" rows={[]} />);
    screen.getByText("Nothing to show");
  });

  const money = {
    estimate: "€5",
    limit: 40,
    unit: "€",
    format: (n: number) => `€${n}`,
  };

  it.each([
    [10, []],
    [32, ["Near the limit"]],
    [40, ["Near the limit"]],
    [41, ["Over the limit"]],
  ])("says how close %s is to the limit", (spent, words) => {
    render(<PriceLimit money={{ ...money, spent }} />);
    expect(
      screen.queryAllByText(/the limit$/).map((n) => n.textContent),
    ).toEqual(words);
  });

  it("changes the limit with the keyboard", async () => {
    const change = vi.fn();
    render(<PriceLimit money={{ ...money, onLimitChange: change }} />);
    screen
      .getByRole("spinbutton", {
        name: "Ask me before it costs more than (€)",
      })
      .focus();
    await userEvent.keyboard("{ArrowUp}");
    expect(change).toHaveBeenCalledWith(41);
  });

  it("renders nothing about money without it", () => {
    const { container } = render(<PriceLimit time="2 hours" />);
    expect(container.textContent).toBe("Agent time2 hours");
    expect(screen.queryByRole("spinbutton")).toBeNull();
    expect(render(<PriceLimit />).container.innerHTML).toBe("");
  });

  const check = (n: number) => ({
    id: `${n}`,
    number: `${n}`,
    text: `Jar ${n}`,
    state: { tone: "good" as const, word: "Sealed" },
  });

  it("shows no check, one with proof and 500", async () => {
    const open = vi.fn();
    const { rerender } = render(<CheckList checks={[]} />);
    screen.getByText("No checks yet");
    rerender(
      <CheckList
        checks={[{ ...check(1), proof: { label: "Proof", onOpen: open } }]}
      />,
    );
    await userEvent.click(button("Proof: 1"));
    expect(open).toHaveBeenCalled();
    const start = performance.now();
    rerender(
      <CheckList checks={Array.from({ length: 500 }, (_, n) => check(n))} />,
    );
    expect(performance.now() - start).toBeLessThan(2000);
    expect(screen.getByRole("list").children).toHaveLength(500);
  });

  it("opens what is under a check, and shows its source and columns", async () => {
    const onToggle = vi.fn();
    const one = (shown: boolean) => ({
      ...check(1),
      source: "From the recipe",
      cells: ["The lid test"],
      details: {
        label: "Proof of",
        open: shown,
        onToggle,
        content: "It held",
      },
    });
    const { rerender } = render(<CheckList checks={[one(false)]} />);
    screen.getByText("From the recipe");
    screen.getByText("The lid test");
    expect(screen.queryByText("It held")).toBeNull();
    const toggle = button("Proof of 1");
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    toggle.focus();
    await userEvent.keyboard("{Enter}");
    expect(onToggle).toHaveBeenCalled();
    rerender(<CheckList checks={[one(true)]} />);
    screen.getByText("It held");
  });

  it("names the columns over them and with each cell", () => {
    render(
      <CheckList
        headings={{ number: "#", text: "Jar", cells: ["Lid"], state: "Seal" }}
        checks={[{ ...check(1), cells: ["Tight"] }]}
      />,
    );
    const [row] = screen.getAllByRole("listitem");
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
    expect(row?.textContent).toBe("1Jar 1Lid: TightSeal: Sealed");
    expect(
      screen.getByRole("list").querySelector("[aria-hidden=true]")?.textContent,
    ).toBe("#JarLidSeal");
  });

  it("says progress in words", () => {
    render(
      <PartProgress
        name="Shelves"
        done={2}
        total={3}
        countText="2 of 3 merged"
        state={{ tone: "good", word: "Growing" }}
      />,
    );
    const bar = screen.getByRole("progressbar", { name: "Shelves" });
    expect(bar).toHaveAttribute("aria-valuetext", "2 of 3 merged");
    screen.getByText("Growing");
  });

  it("shows a run with its facts, checkpoints and actions", async () => {
    const stop = vi.fn();
    const { rerender } = render(
      <RunView
        title="Knead"
        state={{ tone: "good", word: "Working" }}
        facts={[{ label: "Flour", value: "400 g" }]}
        actions={[{ id: "s", label: "Stop", onPress: stop, danger: true }]}
        checkpoints={[{ id: "a", time: "10:09", text: "Fold", current: true }]}
      />,
    );
    await userEvent.click(button("Stop"));
    expect(stop).toHaveBeenCalled();
    const point = within(
      screen.getByRole("list", { name: "Checkpoints" }),
    ).getByRole("listitem");
    expect(point).toHaveAttribute("aria-current", "step");
    expect(point.textContent).toContain("Now");
    screen.getByText("400 g");
    rerender(
      <RunView
        title="Knead"
        state={{ tone: "good", word: "Working" }}
        checkpoints={[]}
      />,
    );
    screen.getByText("No checkpoints yet");
  });

  it("folds details of a log line open and names an error", async () => {
    render(
      <ul>
        <LogLine
          time="1"
          kind="Oven"
          text="Door open"
          error="Failed"
          details="heat"
        />
      </ul>,
    );
    screen.getByText("Failed");
    const details = screen.getByRole("group") as HTMLDetailsElement;
    expect(details.open).toBe(false);
    await userEvent.click(screen.getByText("Details"));
    expect(details.open).toBe(true);
  });
});

describe("a row with a choice", () => {
  it("names the row and says what is chosen", async () => {
    const onChange = vi.fn();
    const choice = {
      options: [
        { value: "right", label: "Right" },
        { value: "wrong", label: "Not right" },
      ],
      value: "right",
      onChange,
    };
    const rows = [{ id: "a", label: "The well is dry", choice }];
    const view = render(<PreviewRows label="Assumed" rows={rows} />);
    const group = within(
      screen.getByRole("group", { name: "The well is dry" }),
    );
    const right = group.getByRole("button", { name: "Right" });
    expect(right.getAttribute("aria-pressed")).toBe("true");
    await userEvent.click(group.getByRole("button", { name: "Not right" }));
    expect(onChange).toHaveBeenCalledExactlyOnceWith("wrong");
    view.rerender(
      <PreviewRows
        label="Assumed"
        rows={[
          {
            id: "a",
            label: "The well is dry",
            choice: { ...choice, disabled: true },
          },
        ]}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: "Not right" }));
    expect(onChange).toHaveBeenCalledTimes(1);
  });
});

describe("LogLines", () => {
  const keys = Array.from({ length: 1000 }, (_, i) => `k${i}`);
  const list = (more: Partial<Parameters<typeof LogLines>[0]> = {}) => (
    <LogLines
      label="Log"
      keys={keys}
      line={(i, row) => (
        <LogLine time="10:00" kind="Oven" text={`Loaf ${i}`} row={row} />
      )}
      {...more}
    />
  );

  it("draws only some of many lines, and says where each one is", () => {
    render(list());
    const drawn = screen.getAllByRole("listitem");
    expect(drawn.length).toBeLessThan(60);
    expect(drawn[0]).toHaveAttribute("aria-setsize", "1000");
    expect(drawn[0]).toHaveAttribute("aria-posinset", "1");
    screen.getByRole("region", { name: "Log" });
    expect(screen.queryByText("Loaf 500")).toBeNull();
  });

  it("brings a line into view and gives it the focus", () => {
    const { rerender } = render(list());
    rerender(list({ aim: { key: "k500" } }));
    expect(document.activeElement?.textContent).toContain("Loaf 500");
  });

  it("keeps what is open in the hands of the list", async () => {
    const change = vi.fn();
    const line = (open: boolean) => (
      <ul>
        <LogLine
          time="10:00"
          kind="Oven"
          text="Baked"
          details="crumbs"
          tools={<button type="button">Copy</button>}
          open={open}
          onOpenChange={change}
        />
      </ul>
    );
    const { rerender } = render(line(false));
    expect(screen.queryByText("crumbs")).toBeNull();
    await userEvent.click(screen.getByText("Details"));
    await waitFor(() => expect(change).toHaveBeenCalledWith(true));
    rerender(line(true));
    screen.getByText("crumbs");
    screen.getByRole("button", { name: "Copy" });
  });
});
