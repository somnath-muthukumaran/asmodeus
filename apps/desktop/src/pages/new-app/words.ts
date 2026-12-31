import {
  type Connection,
  decisionDefaults,
  type FoundCall,
  type FoundRepository,
  type FoundRun,
  type PersonShort,
  type Role,
  type StrategyRow,
} from "@asmodeus/contracts";
import { roleNames } from "../../app/words.ts";
import { limit } from "../../parts/decision/money.ts";
import { about } from "../settings/strategies/words.ts";

/** What was typed and chosen. It is kept until the app is made. */
export type Form = {
  step: number;
  name: string;
  /** Null while it is made from the name. */
  key: string | null;
  kind: "folder" | "address";
  from: string;
  /** What the server looks at. Empty when there is nothing. */
  connection: string;
  /** Repositories that do not belong to the app, by their key. */
  off: Record<string, boolean>;
  /** Calls that the person left out. */
  offCalls: Record<string, boolean>;
  /** How they start, where the person corrected it. */
  runs: Record<string, FoundRun>;
  /** The person said that this is how it starts. */
  confirmed: boolean;
  addRules: string[];
  addTests: boolean;
  strategy: string;
  /** Who works in it. Undefined is the person who makes it. */
  people?: string[];
};

export const empty: Form = {
  step: 0,
  name: "",
  key: null,
  kind: "folder",
  from: "",
  connection: "",
  off: {},
  offCalls: {},
  runs: {},
  confirmed: false,
  addRules: [],
  addTests: false,
  strategy: "",
};

/** What a new look or another folder makes void. */
export const nothingChosen = {
  off: {},
  offCalls: {},
  runs: {},
  confirmed: false,
  addRules: [],
  addTests: false,
};

/** What a person can correct about how a repository runs. */
export const runFields = [
  ["install", "How to install"],
  ["start", "How to start"],
  ["address", "Address"],
  ["readyWhen", "Ready when"],
  ["test", "How to test"],
] as const;

/** Without the empty ones. */
export function corrected(run: FoundRun): FoundRun {
  const kept = { ...run };
  for (const [field] of runFields) {
    if (!kept[field]?.trim()) delete kept[field];
  }
  // A person knows how it starts, where nothing was found.
  if (kept.kind === "tests_only" && kept.start) kept.kind = "opens";
  return kept;
}

/** Who works alone has nobody to choose, so that step is left out. */
export const stepsFor = (alone: boolean) =>
  alone
    ? ["Name", "Code", "Strategy", "Review"]
    : ["Name", "Code", "Strategy", "People", "Review"];

export const titles: Record<string, [string, string]> = {
  Name: ["Name your app", "Its key starts every ticket number."],
  Code: [
    "Where does its code live?",
    "One repository or many, in any language. Their docs become the app's Knowledge.",
  ],
  Strategy: [
    "Are you trying something out, or do customers depend on it?",
    "This decides how carefully agents work, what it costs and when they ask you.",
  ],
  People: [
    "Who works in it?",
    "They see it in their app switcher, and cards about it reach them.",
  ],
  Review: [
    "Check and create",
    "Agents read the code, and Knowledge starts from its README and docs.",
  ],
};

/** Who can sign a plan and its price while no app says otherwise. */
const signers: Role[] = [
  "owner",
  ...((decisionDefaults.decisions.find((one) => one.key === "plan_price")
    ?.roles ?? []) as Role[]),
];

/** Why nobody could approve a plan, or nothing. */
export function peopleHint(people: PersonShort[] | undefined, ids: string[]) {
  const can = people?.some(
    (one) =>
      ids.includes(one.id) && one.roles.some((role) => signers.includes(role)),
  );
  if (!people || can) return undefined;
  const names = [...new Set(signers)].map((role) => roleNames[role]);
  return `Add ${names.length > 1 ? `${names.slice(0, -1).join(", ")} or ${names.at(-1)}` : names[0]}, so that somebody can approve plans.`;
}

export const keyPattern = /^(?!IDEA$)[A-Z]{2,4}$/;

/** The first letters of the words, or of the one word. */
export function keyFrom(name: string) {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const initials = words.map((word) => word[0]).join("");
  const letters = words.length > 1 ? initials : name;
  return letters
    .toUpperCase()
    .replace(/[^A-Z]/g, "")
    .slice(0, 3);
}

/** Those that belong to the app. */
export const chosen = (found: FoundRepository[], off: Form["off"]) =>
  found.filter((one) => !one.belongsTo && !off[one.key]);

export const callKey = ({ caller, called, kind, file }: FoundCall) =>
  [caller, called, kind, file].join("\n");

/** The calls of those that belong to the app, also to and from another app. */
export function callsBetween(
  found: Pick<Connection, "repositories" | "calls"> | undefined,
  off: Form["off"],
) {
  const all = found?.repositories ?? [];
  const own = chosen(all, off).map((one) => one.key);
  const here = [
    ...own,
    ...all.filter((one) => one.belongsTo).map((one) => one.key),
  ];
  return (found?.calls ?? []).filter(
    ({ caller, called }) =>
      (own.includes(caller) && here.includes(called)) ||
      (own.includes(called) && here.includes(caller)),
  );
}

export function byWhat({ kind, file, names }: FoundCall) {
  if (kind === "openapi") return `web address, described in ${file}`;
  if (kind === "events") return `messages: ${names.join(", ")}`;
  if (kind === "proto") return `${names.join(", ")}, described in ${file}`;
  return `the same ${names.length === 1 ? "table" : "tables"}: ${names.join(", ")}`;
}

export const busyStates: Connection["state"][] = [
  "looking",
  "changing",
  "starting",
];

const numbers = ["no", "one", "two", "three", "four", "five"];

export const foundTitle = (n: number) =>
  `I found ${numbers[n] ?? n} ${n === 1 || n === 0 ? "repository" : "repositories"}`;

export const listed = (all: string[]) =>
  all.length > 1
    ? `${all.slice(0, -1).join(", ")} and ${all.at(-1)}`
    : (all[0] ?? "");

export function startsWith({ run }: FoundRepository, corrected?: FoundRun) {
  const { start, kind } = corrected ?? run;
  if (start) return `Starts with: ${start}`;
  return kind === "tests_only"
    ? "Nothing to start, only tests"
    : "No start command found";
}

const reviewers = ["no", "one", "two", "three"];
const count = (n: number) => reviewers[n] ?? String(n);

function cardLine(key: "prototype" | "production", rows: StrategyRow[]) {
  const row = rows.find((one) => one.key === key) as StrategyRow;
  const { name, reviewers } = row.strategy;
  if (row.edited) return `${name}: ${about(row)}`;
  return key === "prototype"
    ? `${name}: fast and cheap. Nobody reviews the code, and it stays out of main.`
    : `${name}: ${count(reviewers.normal)} Reviewer for a normal ticket, ${count(reviewers.risky)} for a risky one, a test for every check, and you try every ticket.`;
}

export const firstQuestion = (rows: StrategyRow[]) => [
  {
    value: "prototype",
    label: "We are trying something out",
    lines: [cardLine("prototype", rows)],
  },
  {
    value: "production",
    label: "Customers depend on it",
    lines: [cardLine("production", rows)],
  },
];

export const strategies = (rows: StrategyRow[], defaultKey?: string) =>
  rows.map((row) => ({
    value: row.key,
    label:
      row.key === defaultKey
        ? `${row.strategy.name} · the default`
        : row.strategy.name,
    lines: [
      about(row),
      `A ticket that would cost more than ${limit(row.strategy.ticketBudgetUSD)} asks first.`,
    ],
  }));
