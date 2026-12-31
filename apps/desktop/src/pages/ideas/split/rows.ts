// The proposed tickets in groups, and what they cover, worked out from what the
// server has.
import type {
  AppShort,
  Document,
  MapRow,
  ModelSize,
  Point,
  Ticket,
} from "@asmodeus/contracts";
import type {
  CoverGridItem,
  CoverGridPoint,
  RowListGroup,
  RowListRow,
} from "@asmodeus/ui";
import { range } from "../../../parts/decision/money.ts";
import { partWords } from "../../../parts/promote/Promote.tsx";
import { riskWords } from "../../home/wishWords.ts";
import { count, listed } from "../../tickets/words.ts";

const sizes: Record<ModelSize, string> = {
  small: "Small",
  standard: "Normal",
  strong: "Large",
};

const merged = ["ready_to_release", "released"];

/** The points that a split has to cover: of the requirements, or of a note. */
export const pointsOf = (documents: Document[]): Point[] =>
  (["requirements", "note"] as const)
    .map((type) => documents.find((one) => one.type === type)?.points)
    .find((points) => points?.length) ?? [];

/** What a ticket waits for before it can start. */
export function waitsFor(ticket: Ticket, all: Ticket[], screens: MapRow[]) {
  const named = screens.filter((row) =>
    ticket.covers.screenIds.includes(row.id),
  );
  return {
    screens:
      ticket.state === "waiting_for_screens"
        ? named.map((row) => row.name)
        : [],
    tickets: ticket.needsIds.flatMap((id) => {
      const needed = all.find((one) => one.id === id);
      return needed && !merged.includes(needed.state) ? [needed.title] : [];
    }),
  };
}

const covers = ({ covers: { points, screenIds } }: Ticket) =>
  listed(
    [
      points.length > 0 && count(points.length, "point"),
      screenIds.length > 0 && count(screenIds.length, "screen"),
    ].filter((one): one is string => !!one),
  );

export function groupsOf(
  tickets: Ticket[],
  screens: MapRow[],
  repositories: AppShort["repositories"],
): RowListGroup[] {
  const rows: Record<"now" | "tickets" | "screens", RowListRow[]> = {
    now: [],
    tickets: [],
    screens: [],
  };
  const priced = tickets.some((one) => one.range);
  for (const one of tickets) {
    const waits = waitsFor(one, tickets, screens);
    const what = covers(one);
    rows[
      waits.screens.length
        ? "screens"
        : waits.tickets.length
          ? "tickets"
          : "now"
    ].push({
      id: one.id,
      number: one.number,
      title: one.title,
      note: [
        listed(
          one.repositories.map(
            ({ repositoryId }) =>
              repositories.find((r) => r.id === repositoryId)?.name ??
              "a repository of another app",
          ),
        ),
        what && `covers ${what}`,
        one.fromPrototype && partWords[one.fromPrototype].toLowerCase(),
        waits.screens.length > 0 &&
          `waits for the ${waits.screens.length > 1 ? "screens" : "screen"} ${listed(waits.screens)}`,
        waits.tickets.length > 0 && `waits for ${listed(waits.tickets)}`,
      ]
        .filter(Boolean)
        .join(" · "),
      flags: one.risks.map((risk) => ({
        tone: "warn",
        word: `Risky: ${riskWords[risk]}`,
      })),
      cells: [
        one.size ? sizes[one.size] : "",
        ...(priced
          ? [one.range ? range(one.range.low, one.range.high) : "Not known"]
          : []),
      ],
    });
  }
  return (
    [
      {
        id: "now",
        title: "Can start now",
        tone: "good",
        line: "No screens needed, or their screens are signed",
      },
      {
        id: "tickets",
        title: "Waiting for other tickets",
        tone: "quiet",
        line: "Start when those are in main",
      },
      {
        id: "screens",
        title: "Waiting for screens",
        tone: "quiet",
        line: "Start when their screens are signed",
      },
    ] as const
  ).flatMap((group) =>
    rows[group.id].length
      ? [
          {
            ...group,
            title: `${group.title} · ${rows[group.id].length}`,
            rows: rows[group.id],
          },
        ]
      : [],
  );
}

export function coverageOf(
  points: Point[],
  screens: MapRow[],
  tickets: Ticket[],
) {
  const rows: CoverGridPoint[] = [
    ...points.map((one) => ({
      id: `p${one.number}`,
      name: `${one.number}. ${one.text}`,
      by: tickets
        .filter((t) => t.covers.points.includes(one.number))
        .map((t) => t.id),
    })),
    ...screens.map((one) => ({
      id: one.id,
      name: `Screen: ${one.name}`,
      by: tickets
        .filter((t) => t.covers.screenIds.includes(one.id))
        .map((t) => t.id),
    })),
  ];
  const items: CoverGridItem[] = tickets.map(({ id, title }) => ({
    id,
    name: title,
  }));
  return { rows, items, open: rows.filter((one) => !one.by.length) };
}
