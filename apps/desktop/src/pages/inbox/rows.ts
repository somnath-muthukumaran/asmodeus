// What the server lists, as rows, and where each row stands on the page.
import type {
  DecisionKind,
  Inbox,
  InboxCard,
  InboxItem,
  InboxNews,
} from "@asmodeus/contracts";

/** What changes here changes the list. */
export const inboxKinds = [
  "decision",
  "job",
  "stage_run",
  "idea",
  "ticket",
  "release",
  "task",
  "app",
  "person",
] as const;

export type DecisionRow = {
  type: "decision";
  item: InboxItem;
  card: InboxCard;
  /** Nobody has given the last answer yet. */
  open: boolean;
  /** Answered, and the answer can still be taken back. */
  counting: boolean;
  /** When it was opened, or answered. */
  at: number;
};
export type NewsRow = {
  type: "news";
  item: InboxItem;
  news: InboxNews;
  at: number;
};
export type Row = DecisionRow | NewsRow;

export type GroupId = "stopped" | "you" | "others" | "updates" | "done";

/** One card of the list: what stands in one group about one thing. */
export type Entry = {
  id: string;
  group: GroupId;
  item: InboxItem;
  rows: Row[];
};

export type Order = "waiting" | "new";

export type Viewer = {
  me: string;
  /** Everything, not only what is the person's own. */
  team: boolean;
};

const stopping: DecisionKind[] = ["conflict", "access", "budget", "stuck"];

const sameDay = (a: number, b: number) =>
  new Date(a).toDateString() === new Date(b).toDateString();

export function rowsOf(inbox: Partial<Inbox> | undefined, now: number): Row[] {
  const decisions = (inbox?.cards ?? []).flatMap((card): DecisionRow[] => {
    const { state, effectiveAt, updatedAt } = card.decision;
    if (state === "void") return [];
    const open = state !== "done" && state !== "sent_back";
    const counting =
      !open && !!effectiveAt && new Date(effectiveAt).getTime() > now;
    const at = new Date(open ? card.openedAt : updatedAt).getTime();
    // Answers of another day are history.
    if (!open && !counting && !sameDay(at, now)) return [];
    return [{ type: "decision", item: card.item, card, open, counting, at }];
  });
  const news = (inbox?.news ?? []).map(
    (one): NewsRow => ({
      type: "news",
      item: one.item,
      news: one,
      at: new Date(one.at).getTime(),
    }),
  );
  return [...decisions, ...news];
}

/** The next moment at which an answer takes effect. */
export function nextEffect(rows: Row[]): number | undefined {
  const times = rows.flatMap((row) =>
    row.type === "decision" && row.counting
      ? [new Date(row.card.decision.effectiveAt ?? 0).getTime()]
      : [],
  );
  return times.length ? Math.min(...times) : undefined;
}

export const waitsFor = (row: Row, person: string) =>
  row.type === "decision" && row.open && row.card.waitsForIds.includes(person);

export const signedBy = (row: DecisionRow, person: string) =>
  row.card.decision.signatures.some((s) => s.personId === person);

/** Undefined is a row that this person is not shown. */
export function groupOf(row: Row, { me, team }: Viewer): GroupId | undefined {
  if (row.type === "news") {
    // A question reaches only the person who is asked.
    return team ||
      row.item.ownerId === me ||
      ["asked", "page_asked"].includes(row.news.kind)
      ? "updates"
      : undefined;
  }
  if (waitsFor(row, me)) {
    return stopping.includes(row.card.decision.kind) ? "stopped" : "you";
  }
  if (!team && !signedBy(row, me)) return undefined;
  return row.open ? "others" : "done";
}

export const groupNames: Record<
  GroupId,
  { title: string; tone: "neutral" | "you" | "bad" }
> = {
  stopped: { title: "Work is stopped", tone: "bad" },
  you: { title: "Waiting for you", tone: "you" },
  others: { title: "Waiting for others", tone: "neutral" },
  updates: { title: "Updates", tone: "neutral" },
  done: { title: "Done today", tone: "neutral" },
};

/**
 * The groups that have something, in their order. What is about one thing
 * stands on one card.
 */
export function groupsOf(rows: Row[], viewer: Viewer, order: Order) {
  return (Object.keys(groupNames) as GroupId[]).flatMap((group) => {
    // What has happened is read from the newest.
    const newest = order === "new" || group === "updates" || group === "done";
    const sorted = rows
      .filter((row) => groupOf(row, viewer) === group)
      .sort((a, b) => (newest ? b.at - a.at : a.at - b.at));
    const entries = new Map<string, Entry>();
    for (const row of sorted) {
      const id = `${group}:${row.item.kind}:${row.item.id}`;
      const entry = entries.get(id);
      if (entry) entry.rows.push(row);
      else entries.set(id, { id, group, item: row.item, rows: [row] });
    }
    return entries.size ? [{ id: group, entries: [...entries.values()] }] : [];
  });
}

export const kinds = [
  { value: "plans", label: "Ideas and plans" },
  { value: "screens", label: "Screens" },
  { value: "code", label: "Code, tests, releases" },
  { value: "requests", label: "Requests" },
  { value: "updates", label: "Updates" },
];

const kindsOf: Partial<Record<DecisionKind, string>> = {
  idea: "plans",
  what: "plans",
  plan_price: "plans",
  budget: "plans",
  questions: "plans",
  stale: "plans",
  look: "screens",
  accept: "code",
  conflict: "code",
  stuck: "code",
  release: "code",
};

export const kindOf = (row: Row) =>
  row.type === "news"
    ? "updates"
    : (kindsOf[row.card.decision.kind] ?? "requests");
