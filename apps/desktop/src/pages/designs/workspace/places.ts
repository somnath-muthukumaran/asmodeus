// What an address of the workspace stands for, and the words around a screen.
import type {
  DesignedItem,
  Designs,
  PersonShort,
  Screen,
  ScreenFileState,
  ScreenState,
} from "@asmodeus/contracts";
import { count } from "../../tickets/words.ts";
import { flowsOf } from "../rows.ts";

export const fileStates: { value: ScreenFileState; label: string }[] = [
  { value: "main", label: "Main view" },
  { value: "empty", label: "When empty" },
  { value: "loading", label: "While loading" },
  { value: "error", label: "When it fails" },
];

export type Place = {
  /** The row of the screen map, or the id of the screen. */
  id: string;
  name: string;
  state: ScreenState;
  screen: Screen | undefined;
};

export type Shown = {
  title: string;
  note: string;
  item: DesignedItem | undefined;
  places: Place[];
};

const alone = (screen: Screen): Place => ({
  id: screen.id,
  name: screen.name,
  state: screen.state,
  screen,
});

/** The screens that an address asks for, or nothing when they are not there. */
export function shownAt(
  { items, screens }: Designs,
  query: URLSearchParams,
): Shown | undefined {
  const signed = (places: Place[]) =>
    [
      count(places.length, "screen"),
      `${places.filter((one) => one.state === "signed").length} signed`,
    ].join(" · ");
  for (const kind of ["ticket", "idea"] as const) {
    const number = query.get(kind);
    if (!number) continue;
    const item = items.find(
      (one) => one.itemKind === kind && one.number === number,
    );
    // Once an idea is split, its screens stand with its tickets.
    const rows = item
      ? item.screens
      : items
          .filter((one) => kind === "idea" && one.ideaId === query.get("of"))
          .flatMap((one) => one.screens)
          .filter(
            (row, at, all) =>
              all.findIndex((one) => one.rowId === row.rowId) === at,
          );
    if (!item && !rows.length) return;
    const places = rows.map((row): Place => {
      const screen = screens.find((one) => one.id === row.screenId);
      return { id: row.rowId, name: row.name, state: row.state, screen };
    });
    return {
      title: item?.title ?? `Screens of ${number}`,
      note: `${signed(places)} · ${number}`,
      item,
      places,
    };
  }
  const file = query.get("file");
  const flow = flowsOf(screens).find((one) =>
    one.screens.some((screen) => screen.id === file),
  );
  if (!flow) return;
  const places = flow.screens.map(alone);
  return {
    title: flow.name,
    note: `${signed(places)} · ${flow.path}`,
    item: undefined,
    places,
  };
}

export const fileOf = (screen: Screen, state: ScreenFileState) =>
  screen.files[state];

/** What happened with a version, for its line in the history. */
export function versionLine(
  { state, signature, asked, authorId }: Screen,
  name: (id: string) => string,
) {
  if (state === "signed")
    return signature
      ? `Signed by ${name(signature.personId)}`
      : "Signed without a card, as the strategy says";
  if (asked) return `${name(asked.personId)} asked for: ${asked.note}`;
  if (state === "changes_asked") return "Changes asked";
  if (state === "in_review") return "Waits for a yes";
  return authorId ? `Changed by ${name(authorId)} by hand` : "Draft";
}

export const namesOf = (people: PersonShort[], me: string) => (id: string) =>
  id === me ? "you" : (people.find((one) => one.id === id)?.name ?? "somebody");

export const capital = (words: string) =>
  words.charAt(0).toUpperCase() + words.slice(1);
