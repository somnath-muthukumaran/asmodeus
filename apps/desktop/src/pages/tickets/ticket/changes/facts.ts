// What the tab "Changes" works out from what the server sends.
import type {
  ChangedFile,
  ChangesOfJob,
  Checkpoint,
  ReviewFinding,
  Role,
  TicketChanges,
} from "@asmodeus/contracts";
import { type ChangeLine, type ChangeLinesProps, visible } from "@asmodeus/ui";
import { roleNames } from "../../../../app/words.ts";
import { partName } from "../../words.ts";
import { runState, taskName } from "../words.ts";

export type Entry = ChangeLinesProps["lines"][number];

export type FileOfJob = {
  key: string;
  file: ChangedFile;
  job: ChangesOfJob;
  /** The last one of the job. */
  checkpoint: Checkpoint;
  /** The one before it, the only one to compare with. */
  earlier: Checkpoint | undefined;
  /** Set for a protected file: who may say yes. */
  approvers: Role[] | undefined;
  findings: ReviewFinding[];
};

export const lastOf = (job: ChangesOfJob) =>
  job.checkpoints.at(-1) as Checkpoint;

export function filesOf({ jobs, findings, protected: kept }: TicketChanges) {
  return jobs.flatMap((job) => {
    const checkpoint = lastOf(job);
    return checkpoint.files.map(
      (file): FileOfJob => ({
        key: `${job.jobId}:${file.path}`,
        file,
        job,
        checkpoint,
        earlier: job.checkpoints.at(-2),
        approvers: kept.find(
          (one) =>
            one.repositoryId === job.repositoryId && one.path === file.path,
        )?.mayApprove,
        findings: findings.filter((one) => one.path === file.path),
      }),
    );
  });
}

/** The jobs of each repository together, in the order they first come. */
export function byRepository(jobs: ChangesOfJob[]) {
  const ids = [...new Set(jobs.map((job) => job.repositoryId))];
  return ids.map((id) => ({
    id,
    jobs: jobs.filter((job) => job.repositoryId === id),
  }));
}

export const jobName = (
  { taskNumber, part }: ChangesOfJob,
  technical: boolean,
) => {
  if (taskNumber) return taskName(taskNumber, part, technical);
  return part ? partName(part, technical) : "The change";
};

export function jobState(job: ChangesOfJob) {
  if (job.state === "working") {
    return `Still writing · checkpoint ${lastOf(job).number}`;
  }
  return job.state === "finished" ? "Done" : runState(job.state);
}

export const total = (files: FileOfJob[]) =>
  files.reduce(
    (sum, { file }) => ({
      added: sum.added + file.added,
      deleted: sum.deleted + file.deleted,
    }),
    { added: 0, deleted: 0 },
  );

export const count = (n: number, one: string, many = `${one}s`) =>
  `${n} ${n === 1 ? one : many}`;

export function protectedWords(roles: Role[], alone: boolean) {
  if (alone) return "Protected · needs your yes";
  const names = roles.map((role) => roleNames[role]);
  const last = names.pop();
  if (!last) return "Protected";
  const who = names.length ? `${names.join(", ")} or ${last}` : last;
  return `Protected · needs a yes from ${who}`;
}

/** They look like files and are none. */
const products = new Set([
  "Node.js",
  "Next.js",
  "Vue.js",
  "Nuxt.js",
  "Three.js",
]);

/**
 * Takes file names and code out of what an agent wrote, for a person without
 * technical details. `paths` are the files that are known to be meant.
 */
export function masking(paths: string[]) {
  const names = [
    ...new Set(paths.flatMap((path) => [path, path.split("/").at(-1) ?? ""])),
  ]
    .filter((name) => name.length > 2)
    // The whole path before its last part.
    .sort((a, b) => b.length - a.length);
  return (text: string) => {
    let out = text.replace(/`[^`]*`/g, "some code");
    for (const name of names) out = out.split(name).join("a file");
    return visible(
      out
        // Any other path or file name, with the line it may carry.
        .replace(
          /(?:[\w.@-]+\/)+[\w.@-]*\.\w+(?::\d+)?|[\w-]+(?:\.[\w-]+)*\.(?:ts|tsx|js|jsx|mjs|go|rs|py|rb|java|kt|swift|php|c|h|cpp|cs|sql|css|html|json|yaml|yml|toml|xml|md|sh|lock|patch|diff|txt|csv|env|vue|svelte|scss|dart|ex|exs|gradle|ini|conf|svg|png|jpe?g|webp)\b(?::\d+)?/g,
          (name) => (products.has(name) ? name : "a file"),
        )
        .replace(/a file:\d+/g, "a file"),
    );
  };
}

export const plainly = (changes: TicketChanges) =>
  masking([
    ...changes.jobs.flatMap((job) =>
      job.checkpoints.flatMap((point) => point.files.map((f) => f.path)),
    ),
    ...changes.protected.map((one) => one.path),
    ...changes.findings.flatMap((one) => (one.path ? [one.path] : [])),
  ]);

/** Unchanged lines that stay on each side of a change. */
const around = 3;

/** Folds the long runs of unchanged lines. */
export function folded(lines: ChangeLine[]): Entry[] {
  const out: Entry[] = [];
  for (let from = 0; from < lines.length; ) {
    let to = from;
    while (lines[to]?.kind === "same") to++;
    if (to === from) {
      out.push(lines[from++] as ChangeLine);
      continue;
    }
    const run = lines.slice(from, to);
    const head = from === 0 ? 0 : around;
    const tail = to === lines.length ? 0 : around;
    // A fold of one or two lines saves nothing.
    if (run.length - head - tail > 2) {
      out.push(...run.slice(0, head), {
        kind: "fold",
        lines: run.slice(head, run.length - tail),
      });
      out.push(...run.slice(run.length - tail));
    } else out.push(...run);
    from = to;
  }
  return out;
}

const hunk = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;

/** The hunks of a unified diff as numbered lines. */
export function linesOf(patch: string): Entry[] {
  const out: Entry[] = [];
  let lines: ChangeLine[] = [];
  let before = 0;
  let after = 0;
  // What the hunk still has to give. Outside a hunk, lines are headers.
  let olds = 0;
  let news = 0;
  let next = 1;
  const end = () => {
    out.push(...folded(lines));
    lines = [];
  };
  for (const raw of patch.split("\n")) {
    const found = hunk.exec(raw);
    if (found) {
      end();
      olds = Number(found[2] ?? 1);
      news = Number(found[4] ?? 1);
      // A side without lines names the line before the place.
      before = Number(found[1]) + (olds ? 0 : 1);
      after = Number(found[3]) + (news ? 0 : 1);
      if (after > next) out.push({ kind: "gap", count: after - next });
      next = after + news;
      continue;
    }
    const sign = raw[0];
    const text = raw.slice(1).replace(/\r$/, "");
    if (sign === "+" && news > 0) {
      news--;
      lines.push({ kind: "added", after: after++, text });
    } else if (sign === "-" && olds > 0) {
      olds--;
      lines.push({ kind: "removed", before: before++, text });
    } else if ((sign === " " || raw === "") && olds > 0 && news > 0) {
      olds--;
      news--;
      lines.push({
        kind: "same",
        before: before++,
        after: after++,
        text,
      });
    }
  }
  end();
  return out;
}

/** A table of this size is still quick. Beyond it, all old then all new. */
const largest = 4_000_000;

/** The lines that differ between two whole texts, numbered and folded. */
export function diffOf(before: string, text: string): Entry[] {
  const split = (all: string) =>
    all ? all.replace(/\n$/, "").split("\n") : [];
  const old = split(before);
  const next = split(text);
  let head = 0;
  while (head < old.length && head < next.length && old[head] === next[head]) {
    head++;
  }
  let tail = 0;
  while (
    tail < old.length - head &&
    tail < next.length - head &&
    old[old.length - 1 - tail] === next[next.length - 1 - tail]
  ) {
    tail++;
  }
  const a = old.slice(head, old.length - tail);
  const b = next.slice(head, next.length - tail);
  const width = b.length + 1;
  // How many lines the rest of both have in common.
  const common =
    a.length * b.length <= largest
      ? new Uint32Array((a.length + 1) * width)
      : undefined;
  const at = (i: number, j: number) => common?.[i * width + j] ?? 0;
  if (common) {
    for (let i = a.length - 1; i >= 0; i--) {
      for (let j = b.length - 1; j >= 0; j--) {
        common[i * width + j] =
          a[i] === b[j]
            ? at(i + 1, j + 1) + 1
            : Math.max(at(i + 1, j), at(i, j + 1));
      }
    }
  }
  const lines: ChangeLine[] = [];
  let i = 0;
  let j = 0;
  const same = (line: string) => {
    lines.push({ kind: "same", before: i + 1, after: j + 1, text: line });
    i++;
    j++;
  };
  for (const line of old.slice(0, head)) same(line);
  const stop = [old.length - tail, next.length - tail] as const;
  while (i < stop[0] || j < stop[1]) {
    if (common && i < stop[0] && j < stop[1] && old[i] === next[j]) {
      same(old[i] as string);
    } else if (
      i < stop[0] &&
      (j >= stop[1] ||
        !common ||
        at(i + 1 - head, j - head) >= at(i - head, j + 1 - head))
    ) {
      lines.push({ kind: "removed", before: i + 1, text: old[i] as string });
      i++;
    } else {
      lines.push({ kind: "added", after: j + 1, text: next[j] as string });
      j++;
    }
  }
  for (const line of old.slice(old.length - tail)) same(line);
  return folded(lines);
}

/** Takes these lines out of the folds, so that what stands under them is seen. */
export function unfolded(lines: Entry[], wanted: ReadonlySet<number>) {
  return lines.flatMap((entry): Entry[] => {
    if (entry.kind !== "fold") return [entry];
    const out: Entry[] = [];
    let run: ChangeLine[] = [];
    const end = () => {
      if (run.length) out.push({ kind: "fold", lines: run });
      run = [];
    };
    for (const line of entry.lines) {
      if (line.after !== undefined && wanted.has(line.after)) {
        end();
        out.push(line);
      } else run.push(line);
    }
    end();
    return out;
  });
}
