import type { Document, MapRow } from "@asmodeus/contracts";
import type { PlaceListPlace } from "@asmodeus/ui";
import { expect, it } from "vitest";
import { summaryOf, todayOf, withIdea } from "./places.ts";

const menu = [
  { id: "M1", name: "Payments" },
  { id: "M2", name: "Refunds", under: "M1" },
  { id: "M3", name: "Settings" },
];
const added = (id: string, under?: string): MapRow => ({
  id,
  name: id,
  change: "new",
  why: `Why ${id}`,
  ...(under && { under }),
});
const changed = (id: string, of?: string, under?: string): MapRow => ({
  ...added(id, under),
  change: "changed",
  ...(of && { of }),
});
const map = (screens: MapRow[], more: object = { menu }) =>
  ({ screens, ...more }) as unknown as Document;

/** Each place with what is below it: "Payments(Refunds)". */
const drawn = (places: PlaceListPlace[] = []): string =>
  places
    .map(
      ({ name, flag, places }) =>
        `${name}${flag ? `:${flag.word}` : ""}${places?.length ? `(${drawn(places)})` : ""}`,
    )
    .join(" ");
const after = (document: Document) =>
  drawn(
    withIdea(
      document,
      () => 0,
      () => undefined,
    ),
  );

it("shows the menu of today as it is", () => {
  expect(drawn(todayOf(map([added("S1", "M1")])))).toBe(
    "Payments(Refunds) Settings",
  );
  expect(todayOf(map([], {}))).toEqual([]);
});

it("puts what is new and what changes in its place", () => {
  expect(
    after(map([added("S1", "M1"), added("S2", "S1"), changed("S3", "M2")])),
  ).toBe("Payments(S3:Changed S1:New(S2:New)) Settings");
  // Moved below a new one, and one below a screen that changes too.
  expect(
    after(map([added("S1"), changed("S2", "M2", "S1"), added("S3", "S2")])),
  ).toBe("Payments Settings S1:New(S2:Changed(S3:New))");
  // Not in the list of today, and a map from before there was one.
  expect(after(map([changed("S1", undefined, "M3")]))).toBe(
    "Payments(Refunds) Settings(S1:Changed)",
  );
  expect(after(map([changed("S1"), added("S2", "S1")], {}))).toBe(
    "S1:Changed(S2:New)",
  );
});

it("counts comments by the row, or by the screen that stays", () => {
  const places = withIdea(
    map([changed("S1", "M2")]),
    (part) => ({ S1: 2, M1: 1 })[part] ?? 0,
    (screen) => `about ${screen}`,
  );
  const [payments] = places;
  expect(payments).toMatchObject({ id: "M1", comments: 1 });
  expect(payments?.places?.[0]).toMatchObject({
    id: "S1",
    comments: 2,
    more: "about M2",
  });
});

it("says in one line what the idea does to the screens", () => {
  expect(summaryOf([added("S1"), added("S2"), changed("S3", "M1")])).toBe(
    "2 new screens and 1 screen changes",
  );
  expect(summaryOf([changed("S1"), changed("S2")])).toBe("2 screens change");
});
