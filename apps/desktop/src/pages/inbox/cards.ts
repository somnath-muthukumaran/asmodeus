// The cards of the list.
import type { AppShort } from "@asmodeus/contracts";
import { type EntryCard, lettersOf } from "@asmodeus/ui";
import { type Entry, type Row, waitsFor } from "./rows.ts";
import {
  age,
  answered,
  decisionName,
  icons,
  type Names,
  newsWords,
  stateOf,
  whoDecides,
} from "./words.ts";

export type Shown = Names & {
  appOf: (id: string | undefined) => AppShort | undefined;
  technical: boolean;
  now: number;
};

export const appIdOf = (row: Row) =>
  row.item.appId || (row.type === "decision" ? row.card.decision.appId : "");

/** The words for a thing that has pages, or for a request. */
const itemWords: Partial<Record<Entry["item"]["kind"], string>> = {
  idea: "Idea",
  ticket: "Ticket",
  release: "Release",
  screen: "Screen",
};

const line = (row: Row) => {
  if (row.type === "news") return newsWords(row).text;
  const { question, state } = row.card.decision;
  const text = state === "sent_back" ? `Sent back: ${question}` : question;
  return row.counting ? `${text} · takes effect in a moment` : text;
};

export function cardOf(entry: Entry, shown: Shown): EntryCard {
  const [first] = entry.rows as [Row];
  const { item, group } = entry;
  const app = shown.appOf(appIdOf(first));
  const status = stateOf(item);
  const word = itemWords[item.kind];
  const shared = {
    id: entry.id,
    // The longest wait, or what happened last.
    age: age(
      group === "updates" || group === "done"
        ? first
        : entry.rows.reduce((a, b) => (a.at < b.at ? a : b)),
      shown.now,
    ),
    ...(status && { status }),
    ...(app && { mark: { text: lettersOf(app.name), name: app.name } }),
    ...(shown.technical && item.number && { number: item.number }),
    waiting: entry.rows.some((row) => waitsFor(row, shown.me)),
    quiet: group === "done",
  };

  if (entry.rows.length > 1) {
    return {
      ...shared,
      kind: `${entry.rows.length} ${group === "updates" ? "updates" : "decisions"}`,
      icon: "inbox",
      title: item.title,
      text: entry.rows.map((row) => ({
        text: line(row),
        waiting: waitsFor(row, shown.me),
      })),
      item: word ?? "Request",
    };
  }

  if (first.type === "news") {
    const { kind, icon, text } = newsWords(first);
    return {
      ...shared,
      kind,
      icon,
      busy: first.news.kind === "working",
      title: item.title,
      text,
      ...(word && { item: word }),
    };
  }

  const { question, reason } = first.card.decision;
  return {
    ...shared,
    kind: decisionName(first),
    icon: icons[first.card.decision.kind],
    title: question,
    text:
      group === "done"
        ? answered(first, shown)
        : (group === "others" && whoDecides(first, shown)) || reason,
    // A request has no title but its question.
    ...(word && { item: item.title }),
  };
}
