// What the page says about an idea, worked out from what the server has.
import type {
  DecisionKind,
  Document,
  DocumentType,
  Idea,
  InboxCard,
  ItemEntry,
  MapRow,
  PersonShort,
  RunRow,
  StageKey,
  StageRun,
  Ticket,
} from "@asmodeus/contracts";
import { stateWords } from "../../tickets/ticket/Documents.tsx";
import { openCards } from "../../tickets/ticket/facts.ts";
import { count, decisionName, listed } from "../../tickets/words.ts";

export type Tab =
  | "conversation"
  | "overview"
  | "requirements"
  | "map"
  | "screens"
  | "documents"
  | "tickets";

export type Stage = {
  key: StageKey;
  name: string;
  /** Where its result stands. */
  tab: Tab;
  open: string;
  state: "done" | "now" | "next" | "off";
  line: string;
  /** Set when a person has to say something about it. */
  waits: boolean;
  document: Document | undefined;
  /** What it is for, before it has a result. */
  about: string;
};

type Plan = Pick<Stage, "key" | "name" | "tab" | "open" | "about"> & {
  type: DocumentType;
  card: DecisionKind;
};

const plans: Plan[] = [
  {
    key: "discovery",
    name: "Discovery",
    tab: "documents",
    open: "Open the documents",
    type: "brief",
    card: "what",
    about:
      "An agent reads the code and what is written here, and asks what it could not find.",
  },
  {
    key: "prd",
    name: "Requirements",
    tab: "requirements",
    open: "Open the requirements",
    type: "requirements",
    card: "what",
    about: "They say what has to be true when it is built.",
  },
  {
    key: "map",
    name: "Screen map",
    tab: "map",
    open: "Open the screen map",
    type: "screen_map",
    card: "look",
    about: "It names every screen that is new or changes.",
  },
  {
    key: "screens",
    name: "Screens",
    tab: "screens",
    open: "Open the screens",
    type: "screen",
    card: "look",
    about: "Every screen of the map, with its real words and all its states.",
  },
  {
    key: "slicing",
    name: "Split into tickets",
    tab: "tickets",
    open: "Open the tickets",
    type: "split",
    card: "plan_price",
    about:
      "Every requirement goes into a ticket. You see the price before anything is built.",
  },
];

/** The stages after the last one that a person wanted. */
const beyond: Record<NonNullable<Idea["until"]>, StageKey[]> = {
  what: ["map", "screens", "slicing"],
  look: ["slicing"],
  plan_price: [],
};

const latest = (runs: StageRun[], stage: StageKey) =>
  runs
    .filter((run) => run.stage === stage)
    .reduce<StageRun | undefined>(
      (last, run) => (last && last.attempt > run.attempt ? last : run),
      undefined,
    );

export const isOver = ({ state }: Idea) =>
  ["declined", "cancelled", "done"].includes(state);

export function stagesOf(
  idea: Idea,
  runs: StageRun[],
  documents: Document[],
  cards: InboxCard[],
): Stage[] {
  const paused = idea.flags.some((flag) => flag.kind === "paused");
  const stopped = idea.state === "cancelled" || idea.state === "declined";
  const waiting = openCards(cards).map((card) => card.decision);
  return plans.map(({ type, card, ...plan }): Stage => {
    const document = documents.find((d) => d.type === type);
    const run = latest(runs, plan.key);
    const asks = waiting.find(
      (one) =>
        one.kind === card &&
        // What has its yes waits no more, also when the card covers it.
        document?.state !== "signed" &&
        // One card can be about two stages. It says which it covers.
        (!document ||
          one.versions.some((v) => v.documentId === document.id) ||
          !one.versions.length),
    );
    const say = (state: Stage["state"], line: string): Stage => ({
      ...plan,
      state,
      line,
      waits: !!asks && state !== "off" && state !== "next",
      document,
    });
    const about = asks && `${decisionName(asks.kind)} waits for a yes`;
    const drawn = plan.key === "map" || plan.key === "screens";
    if (drawn && idea.screensChange === false) {
      return say("off", "Not needed: nothing changes on a screen");
    }
    if (run?.state === "skipped") return say("off", "Not needed");
    if (idea.until && beyond[idea.until].includes(plan.key)) {
      return say("off", "Not asked for");
    }
    if (run?.state === "done" && !run.sentBack) {
      return say("done", about ?? resultOf(document));
    }
    if (!run) return say("next", "Next");
    if (stopped) return say("next", "Stopped");
    if (paused) return say("now", "Paused");
    if (about) return say("now", about);
    return say(
      "now",
      run.state === "running"
        ? "An agent works on it"
        : run.state === "checking" || run.state === "deciding"
          ? "Being checked"
          : "Waits for an agent",
    );
  });
}

export const resultOf = (document: Document | undefined) =>
  document
    ? `Version ${document.version} · ${stateWords[document.state]}`
    : "Done";

const most = 420;

/** The first paragraph of a text, without its headings. */
export function firstWords(text: string) {
  const first = text
    .split(/\n\s*\n/)
    .map((one) => one.trim())
    .find((one) => one && !/^(#|\||---|```|<!--)/.test(one));
  if (!first || first.length <= most) return first;
  return `${first.slice(0, first.lastIndexOf(" ", most))}…`;
}

export const ticketsOf = (idea: Idea, tickets: Ticket[]) =>
  tickets.filter((one) => one.ideaId === idea.id && one.state !== "cancelled");

/** Before the yes to plan and price the tickets are only proposed. */
export const isProposed = ({ state }: Idea) =>
  !["in_build", "done"].includes(state);

export function ticketsLine(idea: Idea, own: Ticket[]) {
  if (!own.length) {
    return idea.state === "in_build" || idea.state === "done"
      ? "This idea has no open tickets."
      : "No tickets yet. The split into tickets comes after the requirements.";
  }
  return isProposed(idea)
    ? `${count(own.length, "ticket is", "tickets are")} proposed. Decide about the plan and its price in the conversation or on Overview.`
    : `This idea became ${count(own.length, "ticket")}.`;
}

/** What it is about, and where it stands. */
export function summaryOf(idea: Idea, stages: Stage[], own: Ticket[]) {
  const names = (list: Stage[]) =>
    listed(
      list.map((one, at) =>
        at ? one.name.charAt(0).toLowerCase() + one.name.slice(1) : one.name,
      ),
    );
  const done = stages.filter((one) => one.state === "done");
  const inMain = own.filter((one) =>
    ["ready_to_release", "released"].includes(one.state),
  ).length;
  return [
    idea.problem,
    !isProposed(idea) && own.length > 0
      ? `${inMain} of ${count(own.length, "ticket")} ${inMain === 1 ? "is" : "are"} finished.`
      : done.length > 0 &&
        `${names(done)} ${done.length === 1 && done[0]?.key !== "prd" && done[0]?.key !== "screens" ? "is" : "are"} done.`,
  ].filter((one): one is string => !!one);
}

export const rowsOf = (documents: Document[]): MapRow[] =>
  documents.find((d) => d.type === "screen_map")?.screens ?? [];

/** The owner, and who decided or wrote something. */
export function peopleOf(
  idea: Idea,
  entries: ItemEntry[],
  documents: Document[],
  people: PersonShort[],
) {
  const notes = new Map<string, Set<string>>();
  const add = (id: string, note: string) =>
    notes.set(id, (notes.get(id) ?? new Set()).add(note));
  add(idea.ownerId, "Owner");
  for (const { decision } of entries) {
    for (const one of decision?.signatures ?? []) add(one.personId, "Decided");
  }
  for (const one of documents) {
    if (one.authorId) add(one.authorId, "Changed a document");
  }
  return [...notes].flatMap(([id, all]) => {
    const person = people.find((p) => p.id === id);
    return person ? [{ person, note: [...all].join(", ") }] : [];
  });
}

/** What ends when the idea is cancelled. */
export function stopsWith(
  idea: Idea,
  runs: RunRow[],
  tickets: Ticket[],
  cards: InboxCard[],
) {
  const own = ticketsOf(idea, tickets).filter(
    (one) =>
      one.state !== "released" &&
      !(one.repositories.length > 0 && one.repositories.every((r) => r.merged)),
  );
  const below = new Set([idea.id, ...own.map((one) => one.id)]);
  const agents = runs.filter(
    (run) => below.has(run.itemId) && run.state === "working",
  ).length;
  const open = openCards(cards).filter((card) => below.has(card.item.id));
  const words = [
    agents > 0 && count(agents, "agent stops", "agents stop"),
    own.length > 0 && count(own.length, "ticket closes", "tickets close"),
    open.length > 0 &&
      `${count(open.length, "decision leaves", "decisions leave")} Inbox`,
  ].filter((one): one is string => !!one);
  return words.length ? listed(words) : "Nothing is running";
}
