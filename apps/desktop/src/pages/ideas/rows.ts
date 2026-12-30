// The ideas as both layouts show them: what each one says, their order and their
// groups.
import type {
  Idea,
  IdeaProgress,
  IdeaState,
  InboxCard,
  PersonShort,
  Release,
  Ticket,
} from "@asmodeus/contracts";
import type { FlagProps } from "@asmodeus/ui";
import { when } from "../../parts/time.tsx";
import {
  agentsWorking,
  count,
  dayOf,
  decisionName,
  inLine,
  listed,
  needYou,
} from "../tickets/words.ts";
import { horizons, stateName } from "./words.ts";

export type Data = {
  ideas: Idea[];
  progress: IdeaProgress[];
  cards: InboxCard[];
  people: PersonShort[];
  /** Left out for those who may not see them. */
  tickets?: Ticket[] | undefined;
  releases?: Release[] | undefined;
};

export type Item = {
  idea: Idea;
  owner: PersonShort | undefined;
  yeses: number;
  gates: number;
  /** How many decisions wait for this person. */
  needs: number;
  stuck: boolean;
  flags: FlagProps[];
  /** Where it stands, for the card of the board. */
  line: { text: string; waiting?: true; stopped?: true; busy?: true };
  /** The flags that the line does not say. */
  more: string[];
  /** What became of it. Nothing before there are tickets. */
  tickets: string | undefined;
  /** Why it is not going ahead. */
  why: string | undefined;
  /** What the search looks through, in small letters. */
  words: string;
};

const over: IdeaState[] = ["declined", "cancelled"];
const hidden: IdeaState[] = ["archived"];

/** Neither on the board nor in the list, but kept with the reason. */
export const isOff = ({ idea }: Item) => over.includes(idea.state);

const byId = <T extends { id: string }>(all: T[]) =>
  new Map(all.map((one) => [one.id, one]));

export function itemsOf(
  data: Data,
  {
    me,
    now,
    alone,
    archived = false,
  }: { me: string; now: Date; alone: boolean; archived?: boolean },
): Item[] {
  const people = byId(data.people);
  const releases = byId(data.releases ?? []);
  const progress = new Map(data.progress.map((p) => [p.ideaId, p]));

  return data.ideas
    .filter((idea) => archived || !hidden.includes(idea.state))
    .map((idea): Item => {
      const at = progress.get(idea.id);
      const owner = people.get(idea.ownerId);
      const open = data.cards.filter(
        ({ item, decision: { state } }) =>
          item.id === idea.id &&
          (state === "waiting" || state === "signed_by_one"),
      );
      const mine = open
        .filter((card) => card.waitsForIds.includes(me))
        .sort((a, b) => a.openedAt.localeCompare(b.openedAt));
      const flagged = over.includes(idea.state) ? [] : idea.flags;
      const flag = (kind: string) => flagged.find((f) => f.kind === kind);
      const stuck = flag("stuck");
      const stuckWords = stuck && `Stuck: ${inLine(stuck.reason)}`;
      const working = at?.working ?? 0;

      const flags: FlagProps[] = [];
      if (mine.length) {
        flags.push({ tone: "you", word: `Needs you · ${mine.length}` });
      }
      if (stuckWords) flags.push({ tone: "bad", word: stuckWords });
      if (flag("late")) flags.push({ tone: "bad", word: "Late" });
      if (flag("paused")) flags.push({ tone: "warn", word: "Paused" });
      if (flag("out_of_date")) {
        flags.push({ tone: "warn", word: "Out of date" });
      }
      if (working) flags.push({ tone: "good", word: agentsWorking(working) });

      const own = data.tickets?.filter(
        (t) => t.ideaId === idea.id && t.state !== "cancelled",
      );
      const tickets = own && ticketsOf(idea, own, releases, now);
      const [first] = mine;
      const [other] = open.filter((card) => card.waitsForIds.length > 0);
      const names = other?.waitsForIds.flatMap(
        (id) => people.get(id)?.name ?? [],
      );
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
            : working
              ? [
                  { text: agentsWorking(working), busy: true },
                  agentsWorking(working),
                ]
              : other && names?.length
                ? [
                    {
                      text: `Waiting for ${listed(names)}: ${decisionName(other.decision.kind).toLowerCase()}`,
                    },
                  ]
                : [{ text: standing(idea, owner, tickets, now, alone) }];

      return {
        idea,
        owner,
        yeses: at?.yeses ?? 0,
        gates: at?.gates ?? 0,
        needs: mine.length,
        stuck: !!stuck,
        flags,
        line,
        more: flags.map((f) => f.word).filter((word) => word !== said),
        tickets,
        why: at?.why,
        words: [
          idea.number,
          idea.number.replace("-", ""),
          idea.title,
          idea.goal,
          owner?.name,
          stateName(idea.state),
        ]
          .join(" ")
          .toLowerCase(),
      };
    });
}

function standing(
  idea: Idea,
  owner: PersonShort | undefined,
  tickets: string | undefined,
  now: Date,
  alone: boolean,
) {
  if (idea.state === "draft") return "Draft · only you can see it";
  if (idea.state === "new") {
    return [
      "New idea",
      !alone && owner?.name,
      when(new Date(idea.createdAt), now),
    ]
      .filter(Boolean)
      .join(" · ");
  }
  if (idea.state === "done") {
    return ["Done", tickets].filter(Boolean).join(" · ");
  }
  if (idea.state === "in_build" && tickets) return tickets;
  return stateName(idea.state);
}

/** "4 tickets · 2 in PAY-R5" */
function ticketsOf(
  idea: Idea,
  own: Ticket[],
  releases: Map<string, Release>,
  now: Date,
) {
  if (!own.length) return undefined;
  // Before the yes to plan and price nothing is certain.
  if (idea.state !== "in_build" && idea.state !== "done") {
    return `${own.length} proposed`;
  }
  const all = count(own.length, "ticket");
  const [first] = [
    ...new Set(own.flatMap((t) => releases.get(t.releaseId ?? "") ?? [])),
  ].sort((a, b) => (a.date ?? "9999").localeCompare(b.date ?? "9999"));
  if (!first) return all;
  const inIt = own.filter((t) => t.releaseId === first.id).length;
  if (inIt < own.length) return `${all} · ${inIt} in ${first.number}`;
  return first.state === "released" && first.date
    ? `${all} · released ${dayOf(first.date, now)}`
    : `${all} · ${first.number}`;
}

const numbers = new Intl.Collator("en", { numeric: true });

/** What waits for the reader first, then what is stuck, then by number. */
export const sorted = (items: Item[]) =>
  [...items].sort(
    (a, b) =>
      Number(b.needs > 0) - Number(a.needs > 0) ||
      Number(b.stuck) - Number(a.stuck) ||
      numbers.compare(a.idea.number, b.idea.number),
  );

export type Grouping = "horizon" | "goal" | "owner" | "none";

export type Group = {
  id: string;
  /** Left out without grouping. */
  title?: string;
  line?: string;
  flags: FlagProps[];
  items: Item[];
};

export function groupsOf(items: Item[], by: Grouping): Group[] {
  if (by === "none") {
    return items.length ? [{ id: "all", flags: [], items }] : [];
  }
  const keyOf = ({ idea, owner }: Item) =>
    by === "horizon"
      ? (idea.horizon ?? "later")
      : by === "goal"
        ? (idea.goal ?? "")
        : (owner?.name ?? "");
  const known = horizons.map((h) => h.id as string);
  const keys = [...new Set(items.map(keyOf))].sort((a, b) =>
    by === "horizon"
      ? known.indexOf(a) - known.indexOf(b)
      : // What has none stands last.
        Number(!a) - Number(!b) || a.localeCompare(b),
  );
  return keys.map((key) => {
    const own = items.filter((item) => keyOf(item) === key);
    const horizon =
      by === "horizon" ? horizons.find((h) => h.id === key) : undefined;
    const needs = own.filter((item) => item.needs > 0).length;
    return {
      id: `${by}:${key}`,
      title:
        horizon?.title ?? (key || (by === "goal" ? "No goal yet" : "Nobody")),
      line: [count(own.length, "idea"), horizon?.line]
        .filter(Boolean)
        .join(" · "),
      flags: needs ? [{ tone: "you", word: needYou(needs) }] : [],
      items: own,
    };
  });
}
