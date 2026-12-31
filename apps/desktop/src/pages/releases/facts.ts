// What a release needs now, worked out from its tickets and the merge queue.
import {
  type Decision,
  type InboxCard,
  type MergeEntry,
  type Release,
  states,
  type Ticket,
} from "@asmodeus/contracts";
import type { StatusProps } from "@asmodeus/ui";
import { counts } from "../../parts/decision/Counting.tsx";
import type { Item } from "../tickets/rows.ts";
import {
  dayOf,
  daysPast,
  listed,
  stateName,
  toneOf,
} from "../tickets/words.ts";

export type Row = {
  item: Item;
  /** All of it is in main. */
  merged: boolean;
  /** In the queue of the app, if it is there. */
  entry: MergeEntry | undefined;
  /** Far from done: nobody can accept it soon. */
  far: boolean;
  line: string;
  tone: "bad" | "you" | "quiet";
};

const near = ["in_review", "in_test", "ready_to_release", "released"];

export const titlesOf = (rows: Row[]) =>
  listed(rows.map((row) => row.item.ticket.title));

export const isMerged = (ticket: Ticket, entry?: MergeEntry) =>
  ["ready_to_release", "released"].includes(ticket.state) &&
  ticket.repositories.every((repository) => repository.merged) &&
  !entry?.takeBack;

/** The tickets of a release in their order. A cancelled one counts no more. */
export function rowsOf(
  release: Release,
  items: Item[],
  queue: MergeEntry[],
  today: Date,
): Row[] {
  const found = new Map(items.map((item) => [item.ticket.id, item]));
  return release.ticketIds.flatMap((id): Row[] => {
    const item = found.get(id);
    if (!item || item.ticket.state === "cancelled") return [];
    const entry = queue.find((one) => one.ticketId === id);
    const merged = isMerged(item.ticket, entry);
    const row = {
      item,
      merged,
      entry,
      far: !merged && !entry && !near.includes(item.ticket.state),
      tone: "quiet" as const,
    };
    if (item.ticket.state === "released") {
      const out = release.releasedAt;
      return [
        {
          ...row,
          line: out ? `Out since ${dayOf(out.slice(0, 10), today)}` : "Is out",
        },
      ];
    }
    if (merged) return [{ ...row, line: "In main, all tests passed" }];
    if (entry) {
      return [
        {
          ...row,
          line: entryLine(entry),
          tone: entry.state === "failed" ? "bad" : "quiet",
        },
      ];
    }
    return [
      {
        ...row,
        line: item.line.text,
        tone: item.line.stopped ? "bad" : item.line.waiting ? "you" : "quiet",
      },
    ];
  });
}

export function entryLine({ state, takeBack, why }: MergeEntry) {
  if (state === "failed") {
    return `${takeBack ? "Could not be taken out" : "Does not fit yet"}: ${why ?? "the tests failed"}`;
  }
  if (state === "merging") {
    return takeBack
      ? "Is taken out of main, and all tests run"
      : "Is put together with main, and all tests run";
  }
  return why ?? (takeBack ? "Waits to be taken out" : "Waits for its turn");
}

export const isOpenCard = (decision: Decision) =>
  decision.state === "waiting" ||
  decision.state === "signed_by_one" ||
  counts(decision);

export type Phase =
  | "cancelled"
  | "released"
  | "ready"
  | "hold"
  | "empty"
  | "ask"
  | "failed"
  | "merging"
  | "late"
  | "wait";

export const lateBy = (release: Release, today: Date) =>
  release.date && !["released", "cancelled"].includes(release.state)
    ? Math.max(0, daysPast(release.date, today))
    : 0;

export function phaseOf(
  release: Release,
  rows: Row[],
  card: InboxCard | undefined,
  today: Date,
): Phase {
  if (release.state === "cancelled") return "cancelled";
  if (release.state === "released") return "released";
  if (release.state === "ready_to_release") return "ready";
  if (card) return "ask";
  if (release.flags.some((flag) => flag.kind === "paused")) return "hold";
  if (!rows.length) return "empty";
  if (rows.some((row) => row.entry?.state === "failed")) return "failed";
  if (rows.some((row) => row.entry?.state === "merging")) return "merging";
  if (lateBy(release, today) > 0 && rows.some((row) => row.far)) return "late";
  return "wait";
}

export function statusOf(release: Release, phase: Phase): StatusProps {
  if (phase === "ask") return { tone: "you", word: "Waiting for a yes" };
  if (phase === "hold") return { tone: "warn", word: "On hold" };
  const word = states.release.states[release.state]?.name ?? release.state;
  if (release.state === "merging") return { tone: "info", word };
  return { tone: phase === "ready" ? "good" : "neutral", word };
}

export const statusOfRow = ({ item, merged, entry }: Row): StatusProps =>
  entry?.state === "merging"
    ? { tone: "info", word: "Merging" }
    : merged && item.ticket.state !== "released"
      ? { tone: "good", word: "Merged" }
      : { tone: toneOf(item.ticket.state), word: stateName(item.ticket.state) };

/** What is built on the given tickets moves with them. */
export function builtOn(ids: string[], rows: Row[]): string[] {
  const all = [...ids];
  for (const id of all) {
    for (const { item, merged } of rows) {
      const { ticket } = item;
      if (!merged && ticket.needsIds.includes(id) && !all.includes(ticket.id)) {
        all.push(ticket.id);
      }
    }
  }
  return all;
}

/** The commits as text, one line for each repository. */
export const versionOf = (
  release: Release,
  repositories: { id: string; name: string }[],
) =>
  release.commits.map(({ repositoryId, commit }) => ({
    id: repositoryId,
    name: repositories.find((r) => r.id === repositoryId)?.name ?? "Code",
    commit,
  }));

/** The day of this computer, as a date field wants it. */
export const dateText = (day: Date) =>
  [
    day.getFullYear(),
    String(day.getMonth() + 1).padStart(2, "0"),
    String(day.getDate()).padStart(2, "0"),
  ].join("-");
