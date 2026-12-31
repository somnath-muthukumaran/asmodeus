// What the log says: one line for each moment or step.
import type {
  Checkpoint,
  JobMessage,
  RunMoment,
  RunStep,
} from "@asmodeus/contracts";
import type { WorkItem } from "@asmodeus/ui";

export type Filter = "all" | "command" | "file" | "message" | "problem";

export const filters: [Filter, string][] = [
  ["all", "All"],
  ["command", "Commands"],
  ["file", "Files"],
  ["message", "Messages"],
  ["problem", "Problems"],
];

/** Steps that did not come while this page had no connection. */
export type Gap = {
  /** The number of the first that came later. */
  before: number;
  at: string;
  seconds: number;
  count: number;
};

export type Line = {
  key: string;
  at: string;
  kind: string;
  text: string;
  group: Exclude<Filter, "all"> | "other";
  failed?: boolean;
  code?: string;
  note?: string;
  mark?: "point" | "gap";
  /** A file that was changed, of a step. */
  path?: string;
  output?: string;
  /** What opens, when it is not an output. */
  opens?: string;
  /** What an agent wrote, with its marks. */
  written?: true;
  /** What a person wrote to the agent. */
  message?: JobMessage;
  leftOut?: number;
  /** Which checkpoint this line is, counted through the run. */
  point?: number;
};

// Colours and cursor moves of a terminal, window titles, and what else would
// not show as text.
const codes =
  // biome-ignore lint/suspicious/noControlCharactersInRegex: they are what is looked for
  /\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)?|\x1b\[[0-?]*[ -/]*[@-~]|\x1b[ -/]*[0-~]|[\x00-\x08\x0b-\x1f\x7f]/g;

export const plainText = (text: string) =>
  text.replace(/\r\n/g, "\n").replace(codes, "");

const momentKinds: Record<RunMoment["kind"], string> = {
  started: "Start",
  checkpoint: "Saved",
  broke_off: "Stop",
  moved: "Moved",
  message: "Message",
  card: "Question",
  ended: "End",
};

const stepKinds: Record<RunStep["kind"], string> = {
  text: "Message",
  thinking: "Thinking",
  command: "Command",
  file: "File",
  question: "Question",
  error: "Problem",
  checkpoint: "Saved",
  connection: "Break",
  end: "End",
};

const groups: Partial<Record<RunStep["kind"], Line["group"]>> = {
  command: "command",
  file: "file",
  text: "message",
  thinking: "message",
  question: "message",
  error: "problem",
  connection: "problem",
};

const plainly = {
  command: "Ran a command",
  file: "Changed a file",
};

const took = (seconds: number) =>
  seconds < 1
    ? "under 1 s"
    : seconds < 120
      ? `${Math.round(seconds)} s`
      : `${Math.round(seconds / 60)} min`;

const many = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

const answers = /^([\s\S]*?)```json\s*\n([\s\S]*?)\n?```\s*$/;

/** "Checkpoint 2", or only "Checkpoint" when it cannot be told which. */
const pointName = (one: Checkpoint | undefined) =>
  one ? `Checkpoint ${one.number}` : "Checkpoint";

function stepLine(
  step: RunStep,
  checkpoints: Checkpoint[],
  point: number,
): Line {
  const { kind, seconds, failed } = step;
  const line: Line = {
    key: `s${step.number}`,
    at: step.at,
    kind: stepKinds[kind],
    text: "",
    group: groups[kind] ?? "other",
    ...(failed && { failed }),
  };
  if (kind === "checkpoint") {
    const one = checkpoints[point];
    line.text = `${pointName(one)}: the work was saved`;
    line.mark = "point";
    line.point = point;
  } else if (kind === "connection") {
    line.text = plainText(step.text);
    line.mark = "gap";
  } else if (kind === "thinking") {
    line.text = "Thought about it";
    line.output = plainText(step.text);
    line.opens = "Thinking";
  } else if (kind === "command" || kind === "file") {
    line.text = plainly[kind];
    line.code = plainText(step.text);
    if (kind === "file") line.path = step.text;
    else {
      const result = failed ? "Failed" : "Passed";
      line.note = seconds ? `${result} · ${took(seconds)}` : result;
      if (step.output !== undefined) line.output = plainText(step.output);
      if (step.leftOut) line.leftOut = step.leftOut;
    }
  } else {
    line.text = plainText(step.text);
    if (kind === "text") {
      // The end of the work is an answer for the app, not for a reader.
      const [, said = "", answer] = answers.exec(line.text) ?? [];
      if (answer !== undefined) {
        line.text = said.trim() || "Handed in its answer";
        line.output = answer;
        line.opens = "Its answer to the app";
      }
      line.written = true;
    }
  }
  return line;
}

export function linesOf({
  moments,
  checkpoints,
  steps,
  gaps,
  every,
}: {
  moments: RunMoment[];
  checkpoints: Checkpoint[];
  steps: RunStep[];
  gaps: Gap[];
  /** With every step, or the main moments only. */
  every: boolean;
}): Line[] {
  // With the steps, their own lines say when the work was saved.
  const saved = every && steps.some((step) => step.kind === "checkpoint");
  let point = 0;
  const own: Line[] = [];
  for (const [i, moment] of moments.entries()) {
    const isPoint = moment.kind === "checkpoint";
    if (isPoint && saved) continue;
    const at = isPoint ? point++ : undefined;
    own.push({
      key: `m${i}`,
      at: moment.at,
      kind: momentKinds[moment.kind],
      group: moment.kind === "message" ? "message" : "other",
      text:
        at === undefined
          ? (moment.message?.text ?? moment.text)
          : `${pointName(checkpoints[at])}: the work was saved`,
      ...(moment.message && { message: moment.message }),
      ...(at !== undefined && { mark: "point", point: at }),
    });
  }

  const later = new Map(gaps.map((gap) => [gap.before, gap]));
  const taken: Line[] = [];
  point = 0;
  for (const step of steps) {
    const gap = later.get(step.number);
    if (gap) {
      taken.push({
        key: `g${gap.before}`,
        at: gap.at,
        kind: "Break",
        group: "problem",
        mark: "gap",
        text: `Connection lost for ${took(gap.seconds).replace(/ s$/, " seconds").replace(/ min$/, " minutes")}`,
        note: `${many(gap.count, "step")} loaded when it came back`,
      });
    }
    const at = step.kind === "checkpoint" ? point++ : point;
    if (every || step.kind === "connection") {
      taken.push(stepLine(step, checkpoints, at));
    }
  }

  // Both are in their order already.
  const all: Line[] = [];
  let next = 0;
  for (const line of taken) {
    const time = Date.parse(line.at);
    while (next < own.length && Date.parse((own[next] as Line).at) <= time) {
      all.push(own[next++] as Line);
    }
    all.push(line);
  }
  for (; next < own.length; next++) all.push(own[next] as Line);
  return all;
}

export function filterLines(lines: Line[], filter: Filter, search: string) {
  const wanted = search.trim().toLowerCase();
  if (filter === "all" && !wanted) return lines;
  return lines.filter(
    (line) =>
      (filter === "all" ||
        line.group === filter ||
        (filter === "problem" && line.failed)) &&
      (!wanted ||
        line.text.toLowerCase().includes(wanted) ||
        line.code?.toLowerCase().includes(wanted) ||
        line.output?.toLowerCase().includes(wanted)),
  );
}

export function countsOf(lines: Line[]) {
  const counts = {
    all: lines.length,
    command: 0,
    file: 0,
    message: 0,
    problem: 0,
  };
  for (const line of lines) {
    if (line.group !== "other") counts[line.group]++;
    if (line.failed && line.group !== "problem") counts.problem++;
  }
  return counts;
}

/** The place of a failure: the last step that failed, or else the last stop. */
export function failureOf(steps: RunStep[], moments: RunMoment[]) {
  const step = steps.findLast((one) => one.failed || one.kind === "error");
  if (step) return { key: `s${step.number}`, every: true };
  const at = moments.findLastIndex((one) =>
    ["card", "broke_off", "ended"].includes(one.kind),
  );
  return at < 0 ? undefined : { key: `m${at}`, every: false };
}

const first = 5;
const last = 9;

/** A long output shows its beginning and its end until it is opened. */
export function shortened(output: string) {
  const lines = output.split("\n");
  if (lines.length <= first + last + 2) return undefined;
  return {
    text: [...lines.slice(0, first), "…", ...lines.slice(-last)].join("\n"),
    lines: lines.length,
  };
}

export const readWord = (message: JobMessage) =>
  message.readAt ? "Read" : "Not read yet";

/** The same lines, as a conversation. */
export const itemsOf = (
  lines: Line[],
  clock: (at: string) => string,
  name: (personId: string) => string,
): WorkItem[] =>
  lines.map((line) => ({
    key: line.key,
    time: clock(line.at),
    kind: line.message
      ? "person"
      : line.written
        ? "said"
        : line.group === "command" || line.group === "file" || line.opens
          ? "did"
          : "event",
    text: line.text,
    name: line.message && name(line.message.personId),
    code: line.code,
    note: line.message ? readWord(line.message) : line.note,
    error: line.failed ? "Failed" : undefined,
    details: line.output,
    detailsLabel: line.opens,
  }));
