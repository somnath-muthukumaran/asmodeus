// The tickets as both layouts show them: what each one says, their order and
// their groups.
import {
  type Idea,
  type InboxCard,
  type PersonShort,
  type Release,
  states,
  type Ticket,
  type TicketProgress,
  type TicketState,
} from "@asmodeus/contracts";
import type { FlagProps } from "@asmodeus/ui";
import {
  agentsWorking,
  count,
  dayOf,
  daysPast,
  decisionName,
  inLine,
  listed,
  needYou,
  partName,
  stateName,
} from "./words.ts";

export type Data = {
  tickets: Ticket[];
  progress: TicketProgress[];
  cards: InboxCard[];
  people: PersonShort[];
  /** Left out for those who may not see them. */
  releases?: Release[] | undefined;
  ideas?: Idea[] | undefined;
};

export type Item = {
  ticket: Ticket;
  progress: TicketProgress | undefined;
  owner: PersonShort | undefined;
  release: Release | undefined;
  idea: Idea | undefined;
  /** How many decisions wait for this person. */
  needs: number;
  /** A decision waits for somebody. */
  asked: boolean;
  stuck: boolean;
  working: number;
  /** All that is to be said, the most important first. */
  flags: FlagProps[];
  /** Where it stands, for the card of the board. */
  line: { text: string; waiting?: true; stopped?: true; busy?: true };
  /** The flags that the line does not say. */
  more: string[];
  /** What the search looks through, in small letters. */
  words: string;
};

const over: TicketState[] = ["released", "cancelled"];
const merged: TicketState[] = ["ready_to_release", "released", "cancelled"];

const byId = <T extends { id: string }>(all: T[]) =>
  new Map(all.map((one) => [one.id, one]));

export function itemsOf(data: Data, me: string): Item[] {
  const tickets = byId(data.tickets);
  const people = byId(data.people);
  const releases = byId(data.releases ?? []);
  const ideas = byId(data.ideas ?? []);
  const progress = new Map(data.progress.map((p) => [p.ticketId, p]));
  const cards = new Map<string, InboxCard[]>();
  for (const card of data.cards) {
    const { state } = card.decision;
    if (state === "done" || state === "sent_back" || state === "void") continue;
    const open = cards.get(card.item.id);
    if (open) open.push(card);
    else cards.set(card.item.id, [card]);
  }

  return data.tickets.map((ticket): Item => {
    const at = progress.get(ticket.id);
    const owner = people.get(ticket.ownerId);
    const release = releases.get(ticket.releaseId ?? "");
    const idea = ideas.get(ticket.ideaId ?? "");
    const open = cards.get(ticket.id) ?? [];
    const mine = open
      .filter((card) => card.waitsForIds.includes(me))
      .sort((a, b) => a.openedAt.localeCompare(b.openedAt));
    const done = over.includes(ticket.state);
    const flagged = done ? [] : ticket.flags;
    const flag = (kind: string) => flagged.find((f) => f.kind === kind);
    const stuck = flag("stuck");
    const unmet = done
      ? []
      : ticket.needsIds.flatMap((id) => {
          const needed = tickets.get(id);
          return needed && !merged.includes(needed.state)
            ? [`Waits for ${needed.number}`]
            : [];
        });
    const stuckWords = stuck && `Stuck: ${inLine(stuck.reason)}`;

    const flags: FlagProps[] = [];
    if (mine.length) {
      flags.push({ tone: "you", word: `Needs you · ${mine.length}` });
    }
    if (stuckWords) flags.push({ tone: "bad", word: stuckWords });
    if (flag("late")) flags.push({ tone: "bad", word: "Late" });
    if (flag("paused")) flags.push({ tone: "warn", word: "Paused" });
    if (flag("out_of_date")) flags.push({ tone: "warn", word: "Out of date" });
    for (const word of unmet) {
      flags.push({ tone: "neutral", word, hint: true });
    }

    const working = at?.working ?? 0;
    const others = [
      ...new Set(open.flatMap((card) => card.waitsForIds)),
    ].flatMap((id) => people.get(id)?.name ?? []);
    const [first] = mine;
    // What the line says, and the flag that says the same.
    const [line, said]: [Item["line"], (string | undefined)?] = first
      ? [
          {
            text: `Needs you: ${decisionName(first.decision.kind)}`,
            waiting: true,
          },
          flags[0]?.word,
        ]
      : stuckWords
        ? [{ text: stuckWords, stopped: true }, stuckWords]
        : flag("paused")
          ? [{ text: "Paused" }, "Paused"]
          : working > 0
            ? [{ text: agentsWorking(working), busy: true }]
            : ticket.state === "waiting_for_screens"
              ? [{ text: "Waiting for screens to be signed" }]
              : unmet[0]
                ? [{ text: unmet[0] }, unmet[0]]
                : others.length
                  ? [{ text: `Waits for ${listed(others)}` }]
                  : [{ text: standing(ticket.state, release) }];

    return {
      ticket,
      progress: at,
      owner,
      release,
      idea,
      needs: mine.length,
      asked: open.some((card) => card.waitsForIds.length > 0),
      stuck: !!stuck,
      working,
      flags,
      line,
      more: flags.map((f) => f.word).filter((word) => word !== said),
      words: [
        ticket.number,
        ticket.number.replace("-", ""),
        ticket.title,
        ticket.kind === "bug" ? "bug" : "",
        owner?.name,
        stateName(ticket.state),
        release?.number,
        release?.name,
        idea?.number,
        idea?.title,
      ]
        .join(" ")
        .toLowerCase(),
    };
  });
}

function standing(state: TicketState, release: Release | undefined) {
  if (state === "ready_for_plan") return "Waiting for a ticket plan";
  if (state === "released" && release) return `Released in ${release.number}`;
  return stateName(state);
}

/** The line in place of the parts, while there are no tasks. */
export function noParts({ ticket }: Item, technical: boolean) {
  if (ticket.state === "waiting_for_screens") return "Waits for its screens";
  if (ticket.state === "ready_for_plan") return "Waiting for a ticket plan";
  if (ticket.state === "dev_plan") {
    return ticket.parts.length
      ? `Plan proposes ${listed(ticket.parts.map((p) => partName(p, technical)))}`
      : "Waiting for a ticket plan";
  }
  return "No parts";
}

const numbers = new Intl.Collator("en", { numeric: true });

/** What waits for the reader first, then what is stuck, then by number. */
export const sorted = (items: Item[]) =>
  [...items].sort(
    (a, b) =>
      Number(b.needs > 0) - Number(a.needs > 0) ||
      Number(b.stuck) - Number(a.stuck) ||
      numbers.compare(a.ticket.number, b.ticket.number),
  );

export type Grouping = "release" | "idea" | "owner" | "none";

export type Group = {
  id: string;
  /** Left out without grouping. */
  title?: string;
  line?: string;
  note?: string;
  flags: FlagProps[];
  /** `atLeast` when some of the work has no known price. */
  spent?: { usd: number; limit: number; atLeast: boolean };
  link?: { label: string; name: string; to: string };
  folded?: true;
  items: Item[];
};

export type GroupContext = {
  today: Date;
  /** All tickets of what is shown, for what is true of a whole release. */
  all: Item[];
  /** Search or a filter leaves some out, so no sum is shown. */
  cut: boolean;
  costs: boolean;
};

const ended = (release: Release) =>
  release.state === "released" || release.state === "cancelled";

/** Open releases by date, then what has none, then the released ones. */
function releaseRank(release: Release | undefined): [number, string] {
  if (!release) return [1, ""];
  return ended(release)
    ? [2, release.date ?? ""]
    : [0, `${release.date ?? "9999"} ${release.number}`];
}

const sum = (all: (number | undefined)[]) =>
  all.reduce<number>((total, one) => total + (one ?? 0), 0);

function releaseGroup(
  release: Release,
  all: Item[],
  items: Item[],
  { today, cut, costs }: GroupContext,
): Omit<Group, "id" | "items" | "flags"> & { flags: FlagProps[] } {
  const released = release.state === "released";
  const late =
    !ended(release) && release.date ? daysPast(release.date, today) : 0;
  const when = ended(release)
    ? states.release.states[release.state]?.name.toLowerCase()
    : release.date &&
      `${late > 0 ? "was planned" : "planned"} for ${dayOf(release.date, today)}`;

  const flags: FlagProps[] = [];
  if (late > 0) {
    flags.push({ tone: "bad", word: `${count(late, "day")} late` });
  }
  if (release.state === "merging" || release.state === "ready_to_release") {
    flags.push({
      tone: release.state === "merging" ? "info" : "good",
      word: states.release.states[release.state]?.name ?? release.state,
    });
  }

  const ofIt = all.filter((item) => item.release?.id === release.id);
  const ideas = [
    ...new Set(
      items.flatMap(({ idea }) =>
        idea ? [`${idea.number} ${idea.title}`] : [],
      ),
    ),
  ];
  const fixes = items.some((item) => !item.ticket.ideaId);
  const usd = ofIt.map((item) => item.ticket.spend);
  const max = sum(ofIt.map((item) => item.ticket.limit));
  const notKnown = ofIt.some((item) => item.ticket.priceNotKnown);
  const summed = costs && !cut;
  const known = usd.some((one) => one !== undefined);

  return {
    title: `${release.number} · ${release.name}`,
    line: [
      when,
      count(items.length, "ticket"),
      // With no amount at all there is no sum to say it on.
      summed && notKnown && !(known && max > 0) && "price not known",
    ]
      .filter(Boolean)
      .join(" · "),
    ...(!ended(release) &&
      ideas.length > 0 && {
        note: `From ${ideas.join(", ")}${fixes ? ", plus direct fixes" : ""}`,
      }),
    flags,
    ...(summed &&
      known &&
      max > 0 && {
        spent: { usd: sum(usd), limit: max, atLeast: notKnown },
      }),
    link: {
      label: "Open release",
      name: `Open the release ${release.name}`,
      to: `/releases/${release.number}`,
    },
    ...(released && !cut && { folded: true as const }),
  };
}

export function groupsOf(
  items: Item[],
  by: Grouping,
  context: GroupContext,
): Group[] {
  if (by === "none") {
    return items.length ? [{ id: "all", flags: [], items }] : [];
  }
  const keyOf = (item: Item) =>
    (by === "release"
      ? item.release?.id
      : by === "idea"
        ? item.idea?.id
        : item.owner?.id) ?? "";
  const found = new Map<string, Item[]>();
  for (const item of items) {
    const key = keyOf(item);
    const list = found.get(key);
    if (list) list.push(item);
    else found.set(key, [item]);
  }

  const rank = ([, [first]]: [string, Item[]]): [number, string] => {
    if (by === "release") return releaseRank(first?.release);
    if (by === "idea") {
      return first?.idea ? [0, first.idea.number] : [1, ""];
    }
    return first?.owner ? [0, first.owner.name] : [1, ""];
  };

  return [...found]
    .map((entry) => ({ entry, rank: rank(entry) }))
    .sort(
      (a, b) =>
        a.rank[0] - b.rank[0] ||
        // The newest of the released ones first.
        numbers.compare(a.rank[1], b.rank[1]) * (a.rank[0] === 2 ? -1 : 1),
    )
    .map(({ entry: [key, list] }): Group => {
      const [first] = list;
      const tickets = count(list.length, "ticket");
      const head: Omit<Group, "id" | "items"> =
        by === "release"
          ? first?.release
            ? releaseGroup(first.release, context.all, list, context)
            : { title: "No release yet", line: tickets, flags: [] }
          : by === "idea"
            ? first?.idea
              ? {
                  title: `${first.idea.number} · ${first.idea.title}`,
                  line: tickets,
                  flags: [],
                  link: {
                    label: "Open idea",
                    name: `Open the idea ${first.idea.title}`,
                    to: `/ideas/${first.idea.number}`,
                  },
                }
              : {
                  title: "No idea",
                  line: `Bugs and small changes · ${tickets}`,
                  flags: [],
                }
            : {
                title: first?.owner?.name ?? "Nobody",
                line: tickets,
                flags: [],
              };
      const needs = list.filter((item) => item.needs > 0).length;
      if (needs) {
        head.flags = [...head.flags, { tone: "you", word: needYou(needs) }];
      }
      return { id: `${by}:${key}`, items: list, ...head };
    });
}
