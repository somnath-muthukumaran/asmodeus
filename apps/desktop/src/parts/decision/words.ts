// What a decision card says for each kind of decision.
import {
  type Decision,
  type DecisionKind,
  type DocumentComment,
  type DocumentType,
  decisionDefaults,
  type GateKey,
  type Try,
} from "@asmodeus/contracts";

type Words = {
  /** The heading over the facts of the card. */
  facts: string;
  yes: string;
  no: string;
};

export const kindWords: Record<DecisionKind, Words> = {
  what: {
    facts: "What to know",
    yes: "Yes, that is it",
    no: "Ask for changes",
  },
  look: { facts: "What to know", yes: "Yes, like this", no: "Ask for changes" },
  plan_price: {
    facts: "What to know",
    yes: "Start the work",
    no: "Ask for changes",
  },
  accept: { facts: "What to know", yes: "Accept", no: "Ask for changes" },
  release: {
    facts: "What you approve",
    yes: "Ready to release",
    no: "Hold",
  },
  budget: { facts: "The amounts", yes: "Add more", no: "Leave paused" },
  access: {
    facts: "What it would see",
    yes: "Allow for this run",
    no: "Deny",
  },
  conflict: {
    facts: "What collides",
    // Its answers come with the card.
    yes: "",
    no: "",
  },
  stale: {
    facts: "What was built on it",
    yes: "Redo it",
    no: "Keep it as it is",
  },
  questions: { facts: "The questions", yes: "Send answers", no: "" },
  stuck: { facts: "What was tried", yes: "Try again", no: "" },
  idea: { facts: "What it is about", yes: "Yes, do it", no: "Not now" },
  bug: { facts: "What it is about", yes: "Plan it now", no: "Not now" },
  app: { facts: "What it is about", yes: "Create the app", no: "Decline" },
  page: {
    facts: "What changes",
    yes: "Approve the change",
    no: "Ask for changes",
  },
  file: { facts: "What changes", yes: "I change it myself", no: "Leave it" },
};

const lines: Record<string, string> = {
  try_again: "With a hint from you, or a stronger model.",
  simpler: "Leave this part out for now. It gets its own ticket.",
  skip: "The other tickets go on. This one stays open.",
  help: "Ask somebody, or take over yourself in your editor.",
  split_again: "The work is split into tickets again.",
  cancel_idea: "The idea is cancelled. Nothing more is built.",
  take_back: "What was merged is taken out of main again.",
  repair: "An agent repairs it, and it is checked again.",
  leave: "It stays as it is. Both views stay on record.",
  builder: "A new run joins both. It is reviewed again before it merges.",
  hand: "Its types and tests passed. A Reviewer reads it again.",
  merge_again: "For when the files were settled in main or on the branch.",
};

export function offerLine(key: string, all: { key: string }[]) {
  if (key === "try_again" && all.some((o) => o.key === "take_back")) {
    return "The merge is tried again.";
  }
  return lines[key] ?? "";
}

/** What is asked for with an offered answer, when it is not a hint. */
export const offerNote: Record<string, string> = {
  builder: "Anything it should know",
  hand: "A note for the record",
  merge_again: "A note for the record",
};

export const isGate = (kind: DecisionKind): kind is GateKey =>
  (decisionDefaults.gates as string[]).includes(kind);

const nth =
  "First Second Third Fourth Fifth Sixth Seventh Eighth Ninth Tenth".split(" ");

export const tryName = (at: number) =>
  nth[at] ? `${nth[at]} try` : `Try ${at + 1}`;

export const tryWords: Record<Try["why"], string> = {
  failed: "Failed",
  crashed: "Stopped by itself",
  blocked: "Did not help",
};

export const documentNames: Partial<Record<DocumentType, string>> = {
  note: "Note",
  brief: "Brief",
  requirements: "Requirements",
  screen_map: "Screen map",
  screen: "Screen",
  split: "Split into tickets",
  ticket_plan: "Ticket plan",
  tests: "Tests",
  findings: "Findings",
  proof: "Proof",
  handover: "Handover",
};

/** The gates of an idea as steps. A ticket shows the ones that it had. */
export function stepsOf(
  kind: DecisionKind,
  itemKind: string,
  decisions: Decision[],
) {
  if (!isGate(kind)) return;
  const gates = decisionDefaults.gates;
  const now = gates.indexOf(kind);
  const steps = gates.flatMap((gate, at) => {
    const done = decisions.some((d) => d.kind === gate && d.state === "done");
    const state =
      at === now ? "now" : done ? "done" : at < now ? "off" : "later";
    if (itemKind !== "idea" && state !== "now" && state !== "done") return [];
    const word = {
      now: "now",
      done: "done",
      off: "left out",
      later: "to come",
    }[state];
    const label =
      decisionDefaults.decisions.find((d) => d.key === gate)?.name ?? gate;
    return [{ id: gate, label, state, word } as const];
  });
  return steps.length > 1 ? steps : undefined;
}

/** How a comment on a text is named when the text goes back. */
export const markOf = (one: DocumentComment) =>
  `“${one.words}”${one.forClient ? " (the client says so)" : ""}: ${one.text.replace(/[.\s]+$/, "")}`;
