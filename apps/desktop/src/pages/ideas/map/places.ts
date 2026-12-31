// The menu today and with the idea, worked out from the rows of its map.
import type { Document, MapRow, SameScreen } from "@asmodeus/contracts";
import type { PlaceListPlace } from "@asmodeus/ui";
import { count, listed } from "../../tickets/words.ts";

const flags = {
  new: { tone: "good", word: "New" },
  changed: { tone: "warn", word: "Changed" },
} as const;

type Screen = { id: string; name: string; under?: string | undefined };

function nested<T extends Screen>(
  screens: T[],
  show: (screen: T) => PlaceListPlace,
): PlaceListPlace[] {
  const known = new Set(screens.map((one) => one.id));
  const below = (above: string | undefined): PlaceListPlace[] =>
    screens
      .filter(
        ({ under }) =>
          (under !== undefined && known.has(under) ? under : undefined) ===
          above,
      )
      .map((one) => ({ ...show(one), places: below(one.id) }));
  return below(undefined);
}

export const todayOf = ({ menu }: Document) =>
  nested(menu ?? [], ({ id, name }) => ({ id, name }));

/** Every screen with the idea. One that changes keeps its place and its id. */
export function screensOf({ menu = [], screens = [] }: Document) {
  const idOf = new Map(screens.map((row) => [row.id, row.of ?? row.id]));
  const placed = (row: MapRow, under?: string): Screen & { row: MapRow } => {
    const above = row.under ?? under;
    return {
      id: row.of ?? row.id,
      name: row.name,
      under: above && (idOf.get(above) ?? above),
      row,
    };
  };
  return [
    ...menu.map((one): Screen & { row?: MapRow } => {
      const row = screens.find(({ of }) => of === one.id);
      return row ? placed(row, one.under) : one;
    }),
    ...screens
      .filter(({ of }) => !menu.some((one) => one.id === of))
      .map((row) => placed(row)),
  ];
}

/** The part that comments on a screen belong to. */
export const partOf = (screen: { id: string; row?: MapRow }) =>
  screen.row?.id ?? screen.id;

/** Its places are named by the part that comments belong to. */
export const withIdea = (
  document: Document,
  comments: (part: string) => number,
  more: (screen: string) => PlaceListPlace["more"],
) =>
  nested<Screen & { row?: MapRow }>(screensOf(document), (one) => ({
    id: partOf(one),
    name: one.name,
    comments: comments(partOf(one)),
    ...(one.row && {
      flag: flags[one.row.change],
      note: one.row.why,
      more: more(one.id),
    }),
  }));

export function summaryOf(rows: MapRow[]) {
  const added = rows.filter((row) => row.change === "new").length;
  const changed = rows.length - added;
  return listed(
    [
      added > 0 && count(added, "new screen"),
      changed > 0 && count(changed, "screen changes", "screens change"),
    ].filter((one): one is string => !!one),
  );
}

/** The other ideas, each once. */
export const othersOf = (same: SameScreen[] = []) => [
  ...new Map(same.map((one) => [one.ideaId, one])).values(),
];
