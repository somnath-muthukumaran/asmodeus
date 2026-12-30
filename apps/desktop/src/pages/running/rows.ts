// What the Running page makes of the runs: its groups and its words.
import {
  type PersonShort,
  providerDefaults,
  type RunList,
  type RunRow,
} from "@asmodeus/contracts";
import { lettersOf, type MarkColour } from "@asmodeus/ui";
import { when } from "../../parts/time.tsx";
import { agentName, runName, runState } from "../tickets/ticket/words.ts";
import { count, inLine, partName, spent } from "../tickets/words.ts";

export type Grouping = "status" | "ticket" | "agent";

type State = RunRow["state"];

const attention: State[] = [
  "stuck",
  "waiting",
  "paused",
  "interrupted",
  "with_person",
];

export const needsAttention = (run: RunRow) => attention.includes(run.state);
export const isEnded = (run: RunRow) =>
  run.state === "finished" || run.state === "stopped";

const statusGroups = [
  {
    id: "attention",
    title: "Needs attention",
    tone: "bad",
    empty: "Nothing is stuck or paused.",
    has: needsAttention,
  },
  {
    id: "working",
    title: "Working",
    tone: "good",
    empty: "No agent is working right now.",
    has: (run: RunRow) => run.state === "working",
  },
  {
    id: "start",
    title: "Waiting to start",
    tone: "quiet",
    empty: "Nothing is waiting.",
    has: (run: RunRow) => run.state === "waiting_to_start",
  },
  {
    id: "ended",
    title: "Finished or stopped, last hour",
    tone: "quiet",
    empty: "Nothing finished in the last hour.",
    has: isEnded,
  },
] as const;

export type Group = {
  id: string;
  title: string;
  tone?: "bad" | "good" | "quiet";
  line: string;
  empty?: string;
  runs: RunRow[];
};

type Agent = { name: string; letters: string; colour: MarkColour };

const marks: Record<string, [string, MarkColour]> = {
  Planner: ["PL", "olive"],
  "Backend builder": ["BE", "blue"],
  "Frontend builder": ["FE", "green"],
  Tester: ["QA", "amber"],
  Shaper: ["PR", "violet"],
  Designer: ["DS", "grey"],
};

/** The kind of agent that a run is. Builders differ by their part. */
export function agentOf({ stage, part }: RunRow): Agent {
  let name = agentName(stage);
  if (name === "Builder") {
    if (part === "QA") name = "Tester";
    else if (part === "BE" || part === "FE") {
      name = `${partName(part)} builder`;
    }
  }
  const [letters, colour] = marks[name] ?? [lettersOf(name), "grey" as const];
  return { name, letters, colour };
}

export function groupsOf(runs: RunRow[], by: Grouping): Group[] {
  const line = (of: RunRow[]) => String(of.length);
  if (by === "status") {
    return statusGroups.map(({ has, ...group }) => {
      const of = runs.filter(has);
      return { ...group, line: line(of), runs: of };
    });
  }
  // What needs a person comes first, also between these groups.
  const sorted = statusGroups.flatMap((group) => runs.filter(group.has));
  const found = new Map<string, Group>();
  for (const run of sorted) {
    const id = by === "ticket" ? run.itemId : agentOf(run).name;
    const title = by === "ticket" ? `${run.number} · ${run.title}` : id;
    const group = found.get(id) ?? { id, title, line: "", runs: [] };
    group.runs.push(run);
    group.line = line(group.runs);
    found.set(id, group);
  }
  return [...found.values()];
}

export const isMine = (run: RunRow, me: string) =>
  run.personId === me || run.byHand?.personId === me;

export const providerName = (key: string) =>
  providerDefaults.providers.find((p) => p.key === key)?.name ?? key;

/** "claude-sonnet-5-5-20260101" reads as "Sonnet 5.5". Unknown ones stay. */
export function modelName(model: string, technical: boolean) {
  if (technical) return model;
  const short = model.slice(model.lastIndexOf("/") + 1);
  const claude = /^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?!\d)/.exec(short);
  if (!claude) return short.replace(/^gpt-/, "GPT-");
  const [, family = "", major, minor] = claude;
  const version = minor ? `${major}.${minor}` : major;
  return `${family.charAt(0).toUpperCase()}${family.slice(1)} ${version}`;
}

export function matches(run: RunRow, search: string) {
  const wanted = search.trim().toLowerCase();
  const words = [
    runName(run, false),
    run.taskNumber,
    run.number,
    run.number.replace("-", ""),
    run.title,
    agentOf(run).name,
    run.provider,
    run.provider && providerName(run.provider),
    run.model,
    run.model && modelName(run.model, false),
  ];
  return words.join(" ").toLowerCase().includes(wanted);
}

/** "6 working · 1 stuck · 2 to start". Working always shows. */
export function countLine(runs: RunRow[], elsewhere: number) {
  const of = (state: State) => runs.filter((run) => run.state === state).length;
  const part = (n: number, words: string) => n > 0 && `${n} ${words}`;
  return [
    `${of("working")} working`,
    part(of("stuck"), "stuck"),
    part(of("waiting"), "waiting for someone"),
    part(of("paused"), "paused"),
    part(of("interrupted"), "interrupted"),
    part(of("with_person"), "with a person"),
    part(of("waiting_to_start"), "to start"),
    part(elsewhere, "in other apps"),
  ]
    .filter(Boolean)
    .join(" · ");
}

/** Under the heading that nothing runs in the open app. */
export const elsewhereText = (n: number) =>
  `${count(n, "agent")} ${n === 1 ? "is" : "are"} in your other apps: choose “All apps” at the top left to see them.`;

export const firstName = (people: PersonShort[], id: string) =>
  people.find((p) => p.id === id)?.name.split(" ")[0] ?? "Someone";

/** Whose computer has it. Nothing before it has begun. */
export function whose(run: RunRow, me: string, people: PersonShort[]) {
  if (!run.personId) return undefined;
  if (run.personId === me) return "This computer";
  return `${firstName(people, run.personId)}'s computer`;
}

const hours = new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit",
  minute: "2-digit",
});
const day = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
});

/** "10:12", with the day when it is not today. */
export function clock(at: string, now: Date) {
  const date = new Date(at);
  const time = hours.format(date);
  return date.toDateString() === now.toDateString()
    ? time
    : `${day.format(date)}, ${time}`;
}

export type Status = {
  word: string;
  tone: "bad" | "warn" | "you" | "quiet";
  busy?: boolean;
};

/**
 * What an agent says that it does. Without technical details no command and no
 * path is seen.
 */
export function doingText(doing: string, technical: boolean) {
  if (technical) return doing;
  if (/^Runs /.test(doing)) return "Running a command";
  if (/^Changes /.test(doing)) return "Changing a file";
  return doing;
}

export function statusOf(
  run: RunRow,
  me: string,
  people: PersonShort[],
  now: Date,
  technical: boolean,
): Status {
  const word = run.because ?? runState(run.state);
  if (run.state === "working") {
    const word = doingText(run.doing ?? "Working", technical);
    return { word, tone: "quiet", busy: true };
  }
  if (run.state === "stuck") {
    const why = run.because ? `Stuck: ${inLine(run.because)}` : word;
    return { word: why, tone: "bad" };
  }
  if (run.state === "with_person") {
    const hand = run.byHand;
    if (!hand) return { word, tone: "you" };
    const who = hand.personId === me ? "you" : firstName(people, hand.personId);
    const files = hand.files.length;
    const changed = files > 0 ? ` · ${count(files, "file")} changed` : "";
    return {
      word: `With ${who} since ${clock(hand.since, now)}${changed}`,
      tone: "you",
    };
  }
  if (needsAttention(run)) return { word, tone: "warn" };
  if (run.state === "finished") return { word: "Finished", tone: "quiet" };
  return { word, tone: "quiet" };
}

export function duration(since: string, now: Date) {
  const minutes = Math.floor((now.getTime() - Date.parse(since)) / 60_000);
  if (minutes < 1) return "under 1 min";
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)} h`;
  return count(Math.floor(minutes / (24 * 60)), "day");
}

export function timeOf(run: RunRow, now: Date) {
  if (run.state === "working") return duration(run.since, now);
  if (isEnded(run)) return when(new Date(run.since), now);
  return `for ${duration(run.since, now)}`;
}

/** The spend of the last hour. An amount that is not known is never 0. */
export function hourSpend(
  { usd, priceNotKnown }: RunList["lastHour"],
  per = "",
) {
  if (usd === undefined) return priceNotKnown ? "price not known" : undefined;
  return `${spent(usd)}${per}${priceNotKnown ? ", more not known" : ""}`;
}
