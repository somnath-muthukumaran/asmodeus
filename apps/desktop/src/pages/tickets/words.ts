// The words and tones of the Tickets page.
import {
  type DecisionKind,
  decisionDefaults,
  type PartOfTicket,
  states,
  type TaskState,
  type TicketKind,
  type TicketState,
} from "@asmodeus/contracts";
import type { Tone } from "@asmodeus/ui";

/** The columns of the board, in the order a ticket passes them. */
export const columns: { state: TicketState; tone: Tone }[] = [
  { state: "waiting_for_screens", tone: "warn" },
  { state: "ready_for_plan", tone: "neutral" },
  { state: "dev_plan", tone: "info" },
  { state: "in_dev", tone: "info" },
  { state: "in_review", tone: "info" },
  { state: "in_test", tone: "info" },
  { state: "ready_to_release", tone: "good" },
  { state: "released", tone: "neutral" },
];

export const stateName = (state: TicketState) =>
  states.ticket.states[state]?.name ?? state;

export const toneOf = (state: TicketState): Tone =>
  columns.find((column) => column.state === state)?.tone ?? "neutral";

export const kindNames: Record<TicketKind, string> = {
  feature: "Feature",
  bug: "Bug",
  small_change: "Small change",
};

const partNames: Record<string, string> = {
  BE: "Backend",
  FE: "Frontend",
  QA: "Testing",
  UX: "Design",
  WEB: "Web",
  APP: "App",
  DATA: "Data",
  DOCS: "Docs",
  TEST: "Testing",
};

/** With technical details on, a part goes by its short name. */
export const partName = (part: string, technical = false) =>
  (!technical && partNames[part]) || part;

const taskTones: Record<TaskState, Tone> = {
  not_started: "neutral",
  working: "good",
  stuck: "bad",
  waiting: "warn",
  done: "good",
  stopped: "neutral",
};

export const taskState = ({ state }: PartOfTicket) => ({
  tone: taskTones[state],
  word: states.task.states[state]?.name ?? state,
});

export const decisionName = (kind: DecisionKind) =>
  decisionDefaults.decisions.find((d) => d.key === kind)?.name ?? "Decision";

export const count = (n: number, one: string, many = `${one}s`) =>
  `${n} ${n === 1 ? one : many}`;

export const needYou = (n: number) => `${n} ${n === 1 ? "needs" : "need"} you`;

export const agentsWorking = (n: number) =>
  n === 1 ? "Agent working" : `${n} agents working`;

/** "A, B and C" */
export function listed(words: string[]) {
  const last = words.at(-1) ?? "";
  return words.length > 1
    ? `${words.slice(0, -1).join(", ")} and ${last}`
    : last;
}

/** A reason after "Stuck: ". A short name at the start keeps its capitals. */
export const inLine = (reason: string) =>
  /^[A-Z][a-z' ]/.test(reason)
    ? reason.charAt(0).toLowerCase() + reason.slice(1)
    : reason;

const two = { minimumFractionDigits: 2, maximumFractionDigits: 2 };

/** What was spent, always with cents. */
export const spent = (usd: number) =>
  usd > 0 && usd < 0.01
    ? "under $0.01"
    : `$${usd.toLocaleString("en-US", two)}`;

/** A limit, without cents where there are none. */
export const limit = (usd: number) =>
  Number.isInteger(usd)
    ? `$${usd.toLocaleString("en-US")}`
    : `$${usd.toLocaleString("en-US", two)}`;

export const someNotKnown = "Some work has no known price";

/** Nothing when neither is known. An unknown amount is never shown as 0. */
export function money(usd: number | undefined, max: number | undefined) {
  if (usd === undefined) {
    return max === undefined ? undefined : `limit ${limit(max)}`;
  }
  return max === undefined ? spent(usd) : `${spent(usd)} of ${limit(max)}`;
}

const months = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");

/** The day of a date written as 2026-03-09. */
export function dayOf(date: string, today: Date) {
  const [year = 0, month = 1, day = 1] = date.split("-").map(Number);
  const words = `${day} ${months[month - 1]}`;
  return year === today.getFullYear() ? words : `${words} ${year}`;
}

/** Whole days since a date. Below 1 it has not passed. */
export function daysPast(date: string, today: Date) {
  const [year = 0, month = 1, day = 1] = date.split("-").map(Number);
  const now = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  return Math.round((now - Date.UTC(year, month - 1, day)) / 86_400_000);
}
