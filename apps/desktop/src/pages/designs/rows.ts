// The designs as both layouts show them: where each item stands, what it says,
// and the drawn screens by their folders.
import type {
  DesignedItem,
  Designs,
  Idea,
  InboxCard,
  Me,
  PersonShort,
  Screen,
  ScreenFile,
  ScreenState,
} from "@asmodeus/contracts";
import { may } from "@asmodeus/contracts";
import { listed } from "../tickets/words.ts";

export type Column = "none" | "design" | "wait" | "signed";

export type Item = {
  item: DesignedItem;
  column: Column;
  owner: PersonShort | undefined;
  idea: Idea | undefined;
  /** It waits for this person. */
  needs: boolean;
  line: { text: string; waiting?: true; stopped?: true; busy?: true };
  signed: number;
  /** The screens of this item that are drawn, by their row. */
  drawn: Map<string, Screen>;
  /** What the search looks through, in small letters. */
  words: string;
};

export const stateWords: Record<
  ScreenState,
  { tone: "good" | "warn" | "bad" | "quiet"; word: string }
> = {
  no_file: { tone: "quiet", word: "No file yet" },
  drawing: { tone: "quiet", word: "Draft" },
  in_review: { tone: "warn", word: "Waits for a yes" },
  changes_asked: { tone: "bad", word: "Changes asked" },
  signed: { tone: "good", word: "Signed" },
};

const columnOf = ({ screens, drawing }: DesignedItem): Column => {
  const is = (state: ScreenState) => screens.some((s) => s.state === state);
  if (is("in_review")) return "wait";
  if (screens.length && screens.every((s) => s.state === "signed"))
    return "signed";
  return drawing || is("drawing") || is("changes_asked") || is("signed")
    ? "design"
    : "none";
};

/** The open decision about the screens of an idea. */
const looks = (cards: InboxCard[]) =>
  new Map(
    cards.flatMap((card) =>
      card.decision.kind === "look" &&
      (card.decision.state === "waiting" ||
        card.decision.state === "signed_by_one")
        ? [[card.decision.itemId, card] as const]
        : [],
    ),
  );

export const draws = (me: Me) => may(me, "designs", "edit");
export const isDesigner = (me: Me) =>
  draws(me) && (me.alone || me.person.roles.includes("design"));

export function itemsOf(
  { items, screens }: Designs,
  {
    cards,
    people,
    ideas,
    me,
  }: { cards: InboxCard[]; people: PersonShort[]; ideas: Idea[]; me: Me },
): Item[] {
  const open = looks(cards);
  return items.map((item): Item => {
    const column = columnOf(item);
    const card =
      column === "wait" ? open.get(item.ideaId ?? item.itemId) : undefined;
    const decides = !!card?.waitsForIds.includes(me.person.id);
    const changed = item.screens.find((s) => s.state === "changes_asked");
    const line = ((): Item["line"] => {
      if (decides) return { text: "Needs you: one yes", waiting: true };
      if (item.drawing) return { text: "The Designer is drawing", busy: true };
      if (changed)
        return isDesigner(me)
          ? { text: "Needs you: changes asked", waiting: true }
          : { text: "Changes asked", stopped: true };
      if (column === "none")
        return isDesigner(me)
          ? { text: "Needs you: first screen", waiting: true }
          : {
              text: draws(me)
                ? "No screens yet"
                : "A designer has not started yet",
            };
      if (column === "signed") return { text: "Ready to build from" };
      if (column === "design") return { text: "Draft, nobody was asked yet" };
      const names = (card?.waitsForIds ?? []).flatMap(
        (id) => people.find((one) => one.id === id)?.name ?? [],
      );
      return {
        text: names.length ? `Waits for ${listed(names)}` : "Waits for a yes",
      };
    })();
    const idea = ideas.find((one) => one.id === (item.ideaId ?? item.itemId));
    return {
      item,
      column,
      owner: people.find((one) => one.id === item.ownerId),
      idea,
      needs: !!line.waiting,
      line,
      signed: item.screens.filter((s) => s.state === "signed").length,
      drawn: new Map(
        item.screens.flatMap((s) => {
          const screen = screens.find((one) => one.id === s.screenId);
          return screen ? [[s.rowId, screen] as const] : [];
        }),
      ),
      words: [
        item.number,
        item.title,
        idea?.number,
        idea?.title,
        ...item.screens.map((s) => s.name),
      ]
        .join(" ")
        .toLowerCase(),
    };
  });
}

/** The files of a screen in the order of its states. */
export const filesOf = ({ files }: Screen) =>
  (["main", "empty", "loading", "error"] as const).flatMap((state) => {
    const file: ScreenFile | undefined = files[state];
    return file
      ? [{ state, name: file.file.split("/").at(-1) ?? file.file }]
      : [];
  });

export type Flow = {
  id: string;
  name: string;
  path: string;
  screens: Screen[];
};

/** The screens by their flow, each flow of an app on its own. */
export function flowsOf(screens: Screen[]): Flow[] {
  const flows = new Map<string, Flow>();
  for (const one of screens) {
    const above = one.folder.split("/").slice(0, -1).join("/");
    const id = `${one.repositoryId}/${above}`;
    const flow = flows.get(id) ?? {
      id,
      name: one.flow,
      path: `docs/design/${above ? `${above}/` : ""}`,
      screens: [],
    };
    flow.screens.push(one);
    flows.set(id, flow);
  }
  const byName = (a: { name: string }, b: { name: string }) =>
    a.name.localeCompare(b.name);
  return [...flows.values()]
    .map((flow) => ({ ...flow, screens: flow.screens.sort(byName) }))
    .sort(byName);
}
