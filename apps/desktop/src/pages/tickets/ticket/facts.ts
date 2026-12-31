// What the page says about a ticket, worked out from what the server has.
import type {
  AppShort,
  Idea,
  InboxCard,
  ItemEntry,
  PartOfTicket,
  PersonShort,
  Release,
  Role,
  RunRow,
  Task,
  Ticket,
  TicketState,
} from "@asmodeus/contracts";
import type { Tone } from "@asmodeus/ui";
import { roleNames } from "../../../app/words.ts";
import {
  count,
  decisionName,
  inLine,
  listed,
  partName,
  taskState,
} from "../words.ts";
import { taskName } from "./words.ts";

export type Tab =
  "conversation" | "overview" | "graph" | "changes" | "checks" | "documents";

/** Where a press on a flag leads. */
export type Target =
  { card: string } | { page: string } | { tab: Tab } | { resume: true };

export type TicketFlag = {
  tone: Tone;
  word: string;
  hint?: true;
  to: Target;
  /** What the press does. */
  goes: string;
};

const over: TicketState[] = ["released", "cancelled"];
const merged: TicketState[] = ["ready_to_release", "released", "cancelled"];
export const isOver = (ticket: Ticket) => over.includes(ticket.state);
export const isPaused = (ticket: Ticket) =>
  ticket.flags.some((flag) => flag.kind === "paused");

/** The cards that still wait, the oldest first. */
export const openCards = (cards: InboxCard[]) =>
  cards
    .filter(({ decision: { state } }) =>
      ["waiting", "signed_by_one"].includes(state),
    )
    .sort((a, b) => a.openedAt.localeCompare(b.openedAt));

export const mineOf = (cards: InboxCard[], me: string) =>
  openCards(cards).filter((card) => card.waitsForIds.includes(me));

/** Tickets that have to be in main first, and are not yet. */
export const unmetOf = (ticket: Ticket, tickets: Ticket[]) =>
  ticket.needsIds.flatMap((id) => {
    const needed = tickets.find((t) => t.id === id);
    return needed && !merged.includes(needed.state) ? [needed] : [];
  });

export type FlagContext = {
  tickets: Ticket[];
  release: Release | undefined;
  idea: Idea | undefined;
  mine: InboxCard[];
  cards: InboxCard[];
  runs: RunRow[];
  /** The decisions of this ticket, which the conversation shows. */
  decisionIds: string[];
  maySteer: boolean;
};

export function flagsOf(ticket: Ticket, context: FlagContext): TicketFlag[] {
  const { tickets, release, idea, mine, cards, runs, decisionIds, maySteer } =
    context;
  const flags: TicketFlag[] = [];
  const ideaPage: Target = idea
    ? { page: `/ideas/${idea.number}` }
    : { tab: "documents" };
  const [first] = mine;
  if (first) {
    flags.push({
      tone: "you",
      word: `Needs you · ${mine.length}`,
      to: { card: first.decision.id },
      goes: "Go to the decision",
    });
  }
  if (isOver(ticket)) return flags;

  for (const { kind, reason, clearedBy } of ticket.flags) {
    const why = reason && reason !== "Paused" ? `: ${inLine(reason)}` : "";
    const card = clearedBy.decisionId;
    /** The card that clears it, here or with the idea. */
    const byCard: [Target, string] | undefined = !card
      ? undefined
      : decisionIds.includes(card)
        ? [{ card }, "Go to the decision"]
        : idea
          ? [ideaPage, "Open the idea"]
          : [{ tab: "conversation" }, "Open the conversation"];
    const overview: [Target, string] = [
      { tab: "overview" },
      "Open the overview",
    ];
    const releasePage: [Target, string] | undefined = release && [
      { page: `/releases/${release.number}` },
      "Open the release",
    ];
    const documents: [Target, string] = [
      { tab: "documents" },
      "Open the documents",
    ];
    const [to, goes] =
      kind === "paused"
        ? maySteer
          ? [{ resume: true as const }, "Continue"]
          : overview
        : (byCard ??
          (kind === "late"
            ? (releasePage ?? overview)
            : kind === "out_of_date"
              ? documents
              : overview));
    const words = {
      paused: "Paused",
      late: "Late",
      stuck: "Stuck",
      out_of_date: "Out of date",
    };
    flags.push({
      tone: kind === "stuck" || kind === "late" ? "bad" : "warn",
      word: `${words[kind]}${why}`,
      to,
      goes,
    });
  }

  const stuck = runs.find((run) => run.state === "stuck");
  if (stuck && !ticket.flags.some((flag) => flag.kind === "stuck")) {
    const card = cards.find((c) => c.decision.id === stuck.decisionId);
    const why = card && inLine(decisionName(card.decision.kind));
    flags.push({
      tone: "bad",
      word: why ? `Stuck: ${why}` : "Stuck",
      to: card ? { card: card.decision.id } : { tab: "overview" },
      goes: card ? "Go to the decision" : "Open the overview",
    });
  }

  if (ticket.state === "waiting_for_screens") {
    const screens = ticket.covers.screenIds.length;
    flags.push({
      tone: "warn",
      word: screens
        ? `Waits for ${count(screens, "screen")} to be signed`
        : "Waits for its screens to be signed",
      to: ideaPage,
      goes: idea ? "Open the idea" : "Open the documents",
    });
  }
  for (const needed of unmetOf(ticket, tickets)) {
    flags.push({
      tone: "neutral",
      word: `Waits for ${needed.number}, which is not in main`,
      hint: true,
      to: { page: `/tickets/${needed.number}` },
      goes: `Open ${needed.number}`,
    });
  }
  return flags;
}

export type Linked = {
  relation: "blocked by" | "blocks" | "relates to";
  ticket: Ticket;
};

/** Linked tickets by app, this app first. What cannot be found is left out. */
export function linkedOf(
  ticket: Ticket,
  tickets: Ticket[],
  apps: (id: string) => AppShort | undefined,
) {
  const find = (key: string) =>
    tickets.find((t) => t.id === key || t.number === key);
  const all: Linked[] = [
    ...ticket.needsIds.flatMap((id) => {
      const one = find(id);
      return one ? [{ relation: "blocked by" as const, ticket: one }] : [];
    }),
    ...tickets
      .filter((t) => t.needsIds.includes(ticket.id))
      .map((t) => ({ relation: "blocks" as const, ticket: t })),
    ...ticket.links.flatMap((key) => {
      const one = find(key);
      return one ? [{ relation: "relates to" as const, ticket: one }] : [];
    }),
  ];
  const ids = [...new Set(all.map((l) => l.ticket.appId))].sort(
    (a, b) => Number(b === ticket.appId) - Number(a === ticket.appId),
  );
  return ids.map((id) => ({
    id,
    name: apps(id)?.name ?? "Another app",
    here: id === ticket.appId,
    links: all.filter((l) => l.ticket.appId === id),
  }));
}

export function peopleOf(
  ticket: Ticket,
  entries: ItemEntry[],
  runs: RunRow[],
  people: PersonShort[],
) {
  const notes = new Map<string, Set<string>>();
  const add = (id: string, note: string) =>
    notes.set(id, (notes.get(id) ?? new Set()).add(note));
  add(ticket.ownerId, "Owner");
  for (const id of ticket.codeAuthorIds) add(id, "Changed the code by hand");
  for (const run of runs) {
    if (run.byHand) add(run.byHand.personId, "Works on it by hand");
  }
  for (const { decision } of entries) {
    for (const s of decision?.signatures ?? []) add(s.personId, "Signed");
  }
  return [...notes].flatMap(([id, all]) => {
    const person = people.find((p) => p.id === id);
    return person ? [{ person, note: [...all].join(", ") }] : [];
  });
}

/** Runs that still have something to say. */
export const liveRuns = (runs: RunRow[]) =>
  runs.filter((run) => run.state !== "finished" || run.byHand);

export type Part = PartOfTicket & {
  flag: { tone: Tone; word: string };
  runs: RunRow[];
  /** Why nothing runs for it, when the tasks say so. */
  waits?: string | undefined;
};

export function partsOf(
  parts: PartOfTicket[],
  runs: RunRow[],
  tasks: Task[],
  technical: boolean,
): Part[] {
  const name = (t: Task) => taskName(t.number, t.part, technical);
  return parts.map((part) => {
    const live = liveRuns(runs).filter((run) => run.part === part.part);
    const paused = live.length > 0 && live.every((r) => r.state === "paused");
    let waits: string | undefined;
    for (const task of live.length ? [] : tasks) {
      if (task.part !== part.part || task.state === "done") continue;
      const before = tasks.filter(
        (t) => task.dependsOnIds.includes(t.id) && t.state !== "done",
      );
      if (!before.length) continue;
      waits = `${name(task)} waits for ${listed(before.map(name))}.`;
      break;
    }
    return {
      ...part,
      flag: paused ? { tone: "warn", word: "Paused" } : taskState(part),
      runs: live,
      waits,
    };
  });
}

export function repositoriesOf(
  ticket: Ticket,
  runs: RunRow[],
  known: AppShort["repositories"],
  tasks: Task[] = [],
  /** Those that this person cannot open. */
  closed: string[] = [],
) {
  const all = ticket.repositories.map((repository, at) => {
    const work = tasks.filter(
      (task) =>
        task.repositoryId === repository.repositoryId &&
        task.state !== "stopped",
    );
    const own = liveRuns(runs).filter(
      (run) => run.repositoryId === repository.repositoryId,
    );
    const state: { tone: Tone; word: string } = repository.merged
      ? { tone: "good", word: "Merged" }
      : own.some((run) => run.state === "stuck")
        ? { tone: "bad", word: "Stuck" }
        : own.some((run) => run.state === "working")
          ? { tone: "info", word: "Being built" }
          : // The tests are written before the code, in a commit of their own.
            repository.commit && work.every((task) => task.state === "done")
            ? { tone: "good", word: "Built" }
            : { tone: "neutral", word: "Not built yet" };
    const name = known.find((r) => r.id === repository.repositoryId)?.name;
    return {
      ...repository,
      name: name ?? `Repository ${at + 1}`,
      state,
      done: work.filter((task) => task.state === "done").length,
      tasks: work.length,
      closed: closed.includes(repository.repositoryId),
    };
  });
  const done = all.filter((r) => r.merged).length;
  return {
    all,
    merged: done
      ? `${done} of ${all.length} merged`
      : `${all.length} repositories. They go into main one after the other`,
  };
}

const isDone = (task: Task) => task.state === "done";

/** The groups of the same change in many places. Nothing for other tickets. */
export function groupsOf(tasks: Task[], known: AppShort["repositories"]) {
  const all = tasks.filter((task) => task.group);
  const live = all.filter((task) => task.state !== "stopped");
  if (!live.length) return undefined;
  const at = (task: Task, file: string) => `${task.repositoryId} ${file}`;
  // A task that was made again has its files in the new one.
  const covered = new Set(
    live.flatMap((task) => task.files.map((file) => at(task, file))),
  );
  const row = (key: string, name: string, own: Task[]) => {
    const groups = own.filter((task) => task.state !== "stopped");
    const skipped = own.flatMap((task) =>
      task.state === "stopped"
        ? task.files
            .filter((file) => !covered.has(at(task, file)))
            .map((file) => ({ file, reason: "A person skipped this group." }))
        : [],
    );
    const files =
      skipped.length +
      groups.reduce((sum, { files: { length } }) => sum + length, 0);
    const done = groups.filter(isDone).length;
    return {
      key,
      name,
      files,
      leftOut: [...groups.flatMap((task) => task.leftOut ?? []), ...skipped],
      done,
      total: groups.length,
    };
  };
  const of = (kind: Task["group"]) => all.filter((t) => t.group === kind);
  const groups = of("group");
  const ids = [...new Set(groups.map((task) => task.repositoryId))];
  const places = [
    row("trial", "Trial", of("trial")),
    ...ids.map((id, i) =>
      row(
        id,
        known.find((r) => r.id === id)?.name ?? `Repository ${i + 1}`,
        groups.filter((task) => task.repositoryId === id),
      ),
    ),
  ].filter((one) => one.files);
  const shared = row("shared", "Files that all places need", of("shared"));
  return {
    rows: shared.files ? [...places, shared] : places,
    files: places.reduce((sum, one) => sum + one.files, 0),
    done: live.filter(isDone).length,
    total: live.length,
    trial: places.find((one) => one.key === "trial")?.files ?? 0,
    // The groups only start after a second agent has read the trial.
    checked: groups.some((task) => task.state !== "not_started"),
  };
}

const standing: Record<TicketState, string> = {
  waiting_for_screens:
    "Its screens are not signed yet. Agents build a screen only after it is signed, so nothing is built before that.",
  ready_for_plan: "It waits for a ticket plan.",
  dev_plan: "The ticket plan is being made.",
  in_dev: "It is being built.",
  in_review: "It is being reviewed.",
  in_test: "It is being tested.",
  ready_to_release: "It is in main and ready to release.",
  released: "It is released.",
  cancelled: "It was cancelled. The branch is kept.",
};

export type SummaryContext = {
  parts: Part[];
  runs: RunRow[];
  tickets: Ticket[];
  release: Release | undefined;
  checks: { passed: number; total: number } | undefined;
};

/** Plain sentences, each from one fact. */
export function summaryOf(
  ticket: Ticket,
  { parts, runs, tickets, release, checks }: SummaryContext,
): string[] {
  const out = [standing[ticket.state]];
  if (isOver(ticket)) return out;
  if (isPaused(ticket)) out.push("It is paused.");
  const planning = ["ready_for_plan", "dev_plan"].includes(ticket.state);
  if (planning && !parts.length) out.push("There is no plan yet.");
  for (const part of parts) {
    const state = part.flag.word.toLowerCase();
    out.push(
      `${partName(part.part)} has ${part.done} of ${count(part.tasks, "task")} done${
        part.done < part.tasks ? ` and is ${state}` : ""
      }.`,
    );
  }
  if (runs.some((r) => r.stage === "build" && r.state === "working")) {
    out.push("The code is still changing.");
  }
  for (const flag of ticket.flags) {
    if (flag.kind === "stuck") out.push(`It is stuck: ${inLine(flag.reason)}.`);
    if (flag.kind === "late") {
      out.push(release ? `${release.name} is late.` : "It is late.");
    }
    if (flag.kind === "out_of_date") out.push("Part of it is out of date.");
  }
  for (const needed of unmetOf(ticket, tickets)) {
    out.push(`${needed.number} has to be in main first.`);
  }
  if (checks?.total) {
    out.push(`${checks.passed} of ${checks.total} checks passed.`);
  }
  return out.map((text) => text.replace(/\.\.$/, "."));
}

/** What comes after where it stands now. */
export function nextOf(
  ticket: Ticket,
  { alone, accept }: { alone: boolean; accept: Role[] },
): string[] {
  const names = accept.map((role) => roleNames[role]);
  const tried = alone
    ? "If it has to be tried, you try it and accept it."
    : `If it has to be tried, ${listed(names)} accept it.`;
  const main =
    ticket.repositories.length > 1
      ? "It goes into main, one repository after the other. All tests run again."
      : "It goes into main. All tests run again.";
  const build = "Agents build it, then it is reviewed and tested.";
  switch (ticket.state) {
    case "waiting_for_screens":
      return ["The screens get a yes.", "A plan is made.", build];
    case "ready_for_plan":
    case "dev_plan":
      return ["The plan is finished.", build, tried, main];
    case "in_dev":
      return ["It is reviewed and tested.", tried, main];
    case "in_review":
    case "in_test":
      return [tried, main];
    case "ready_to_release":
      return ["It goes out with its release."];
    default:
      return [];
  }
}
