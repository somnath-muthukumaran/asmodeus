// What the work graph says about a task, and where its box stands.
import type { RunRow, Task, Ticket } from "@asmodeus/contracts";
import { states } from "@asmodeus/contracts";
import type { Tone, WorkGraphBox } from "@asmodeus/ui";
import { listed } from "../../words.ts";
import { isPaused } from "../facts.ts";
import { taskName } from "../words.ts";

/** What it does. A plan that did not say it gives "Backend 3". */
export const titleOf = (task: Task, technical: boolean) =>
  task.title ?? taskName(task.number, task.part, technical);

/** A folder that is named as a whole holds its files. */
function sameFile(a: string, b: string) {
  const plain = (name: string) =>
    `${name
      .replace(/\*+$/, "")
      .replace(/^\.?\//, "")
      .replace(/\/$/, "")}/`;
  const [x, y] = [plain(a), plain(b)];
  return x === "/" || y === "/" || x.startsWith(y) || y.startsWith(x);
}

const shared = (a: Task, b: Task) =>
  a.repositoryId === b.repositoryId
    ? a.files.filter((file) => b.files.some((other) => sameFile(file, other)))
    : [];

/** The last run of a task is the first one here. */
export const runsOfTask = (runs: RunRow[], task: Task) =>
  runs
    .filter((run) => run.taskId === task.id)
    .sort((a, b) => b.since.localeCompare(a.since));

/** The tasks of the plan in use. A cancelled ticket still shows what it had. */
export const planOf = (ticket: Ticket, tasks: Task[]) =>
  ticket.state === "cancelled"
    ? tasks
    : tasks.filter((task) => task.state !== "stopped");

/** Why a task has not begun, or nothing when nothing holds it. */
export function whyNot(task: Task, tasks: Task[], technical: boolean) {
  if (task.state !== "not_started") return undefined;
  const open = tasks.filter((t) => t.id !== task.id && t.state !== "done");
  const before = open.filter((t) => task.dependsOnIds.includes(t.id));
  const name = (t: Task) => titleOf(t, technical);
  const both = (t: Task) => {
    const files = shared(task, t);
    if (!files.length) return "";
    return `, because both change ${technical ? listed(files) : "the same file"}`;
  };
  if (before.length) {
    const one = before.find((t) => shared(task, t).length);
    const names = `Waits for ${listed(before.map(name))}`;
    if (!one) return names;
    return before.length === 1
      ? `${names}${both(one)}`
      : `${names}. It changes the same file as ${name(one)}`;
  }
  const busy = open.find(
    (t) => t.state !== "not_started" && shared(task, t).length,
  );
  return busy && `Runs after ${name(busy)}${both(busy)}`;
}

/** The state of a task in words. */
export function stateOf(
  task: Task,
  ticket: Ticket,
  runs: RunRow[],
  tasks: Task[],
  technical: boolean,
): { tone: Tone; word: string } {
  const old = task.flags.some((flag) => flag.kind === "out_of_date");
  const word = states.task.states[task.state]?.name ?? task.state;
  if (task.state === "done") {
    return old
      ? { tone: "warn", word: `${word}, out of date` }
      : { tone: "good", word };
  }
  if (task.state === "stopped") return { tone: "neutral", word };
  if (task.state === "stuck") return { tone: "bad", word };
  if (isPaused(ticket) || runsOfTask(runs, task)[0]?.state === "paused") {
    return { tone: "warn", word: "Paused" };
  }
  if (old) return { tone: "warn", word: `${word}, out of date` };
  if (task.state === "working") return { tone: "good", word };
  if (task.state === "waiting") return { tone: "warn", word };
  return { tone: "neutral", word: whyNot(task, tasks, technical) ?? word };
}

/** Tasks in steps: each stands after all that it waits for. */
export function stepsOf(tasks: Task[]): Task[][] {
  const known = new Map(tasks.map((task) => [task.id, task]));
  const step = new Map<string, number>();
  const find = (task: Task, on: string[]): number => {
    const had = step.get(task.id);
    if (had !== undefined) return had;
    const before = task.dependsOnIds.flatMap((id) => {
      const other = known.get(id);
      return other && !on.includes(id) ? [find(other, [...on, task.id])] : [];
    });
    const own = before.length ? Math.max(...before) + 1 : 0;
    step.set(task.id, own);
    return own;
  };
  const steps: Task[][] = [];
  for (const task of tasks) {
    const at = find(task, [task.id]);
    while (steps.length <= at) steps.push([]);
    steps[at]?.push(task);
  }
  return steps;
}

export function boxOf(
  task: Task,
  state: { tone: Tone; word: string },
  technical: boolean,
): WorkGraphBox {
  return {
    id: task.id,
    name: titleOf(task, technical),
    note: state.word,
    tone: state.tone,
    working: task.state === "working" && state.tone === "good",
    idle: task.state === "not_started" || task.state === "stopped",
    code: technical ? /[^.]+$/.exec(task.number)?.[0] : undefined,
  };
}

/** Lines between tasks. One that touches a stuck task does not go on. */
export const linesOf = (tasks: Task[]) =>
  tasks.flatMap((task) =>
    task.dependsOnIds.map((from) => ({
      from,
      to: task.id,
      bad: [task, tasks.find((t) => t.id === from)].some(
        (t) => t?.state === "stuck",
      ),
    })),
  );
