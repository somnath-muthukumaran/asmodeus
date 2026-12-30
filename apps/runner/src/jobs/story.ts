// What people can read about a job while it runs: the steps of its agents and
// what each saved commit changed. It is sent beside the work and never holds it
// up. The number of the last step, and what the server has not got yet, are kept
// on the disk, one file for each job.
import { mkdir, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import type { Step } from "../providers/types.ts";
import { cover, coverLines } from "../sandbox/secrets.ts";
import type { Git } from "./git.ts";
import {
  Away,
  type FilePatch,
  type NewCheckpoint,
  Refused,
  type RunStep,
  type ServerClient,
} from "./server.ts";
import { replace } from "./state.ts";

/** A step before it has its number. */
export type Entry = Omit<RunStep, "number" | "delivery" | "at"> & {
  at?: string;
};

export interface Sender {
  jobId: string;
  delivery: number;
  token: string;
}

type Waiting = Pick<
  NewCheckpoint,
  "delivery" | "repositoryId" | "from" | "commit"
> & {
  /** The commit of the checkpoint before. */
  before?: string;
};

interface Kept {
  /** The number of the last step. */
  last: number;
  unsent: RunStep[];
  /** How many steps had to go, because too many waited. */
  dropped: number;
  checkpoints: Waiting[];
  /** By repository: the commit the job began with here, and the last one saved. */
  begun: Record<string, string>;
  saved: Record<string, string>;
  /** Since when the server cannot be reached. */
  awaySince?: number;
  /** Set when another computer may have numbered steps of this job. */
  askFirst?: boolean;
}

interface Log {
  kept: Kept;
  changed: boolean;
  writing: Promise<void>;
  sending?: Promise<void> | undefined;
  refused?: number;
  gone?: boolean;
}

const longestText = 20_000;
const mostLines = 200;
const mostFiles = 5000;
const batch = 200;
/** The server takes 10 MB. This leaves room for what is around the parts. */
const mostBytes = (10 << 20) - 100_000;

const bytes = (value: unknown) => Buffer.byteLength(JSON.stringify(value));
const cut = (text: string) => text.slice(0, longestText).toWellFormed();

/** A long output keeps its beginning and its end. */
export function shorten(output: string): { output: string; leftOut?: number } {
  const lines = output.replace(/\n$/, "").split("\n");
  if (lines.length <= mostLines && output.length <= longestText)
    return { output: output.toWellFormed() };
  const half = (from: string[]) => {
    const kept: string[] = [];
    let room = longestText / 2 - 10;
    for (const line of from.slice(0, mostLines / 2)) {
      if (line.length >= room) {
        // One line that is longer than all the room there is.
        if (kept.length === 0) kept.push(line.slice(0, room));
        break;
      }
      room -= line.length + 1;
      kept.push(line);
    }
    return kept;
  };
  const head = half(lines.slice(0, Math.ceil(lines.length / 2)));
  const end = lines.slice(Math.max(head.length, Math.floor(lines.length / 2)));
  const tail = half(end.reverse()).reverse();
  return {
    output: [...head, "…", ...tail].join("\n").toWellFormed(),
    leftOut: lines.length - head.length - tail.length,
  };
}

/**
 * What Node prints about itself because of the way out of the closed space. It
 * says nothing about the command, and would stand above every output.
 */
const ownNoise =
  /^\(node:\d+\) \[UNDICI-EHPA\] Warning: EnvHttpProxyAgent is experimental.*\n?(?:\(Use `node --trace-warnings .*\n?)?/gm;

/**
 * Turns what a tool says into steps: a command or a change of a file once, when
 * it is over, and what is said or thought in pieces as one.
 */
export function recorder(
  add: (entry: Entry) => void,
  folder: string,
  /** The folder of the job, with what lies beside the code. */
  around = folder,
) {
  let said: { kind: "text" | "thinking"; text: string; at: string } | undefined;
  const open = new Map<string, { from: number; entry: Entry }>();
  const done = new Set<string>();
  const speak = () => {
    if (said?.text.trim()) add({ ...said, text: cut(coverLines(said.text)) });
    said = undefined;
  };
  const finish = () => {
    speak();
    // What still ran has ended with the run.
    for (const { from, entry } of open.values())
      add({ ...entry, seconds: (Date.now() - from) / 1000 });
    open.clear();
  };
  return {
    finish,
    /** Writes down what was said so far, before something else is noted. */
    speak,
    /** A new chat numbers its commands anew. */
    chat() {
      finish();
      done.clear();
    },
    hear(step: Step) {
      const at = new Date().toISOString();
      if (step.type === "text" || step.type === "thinking") {
        const kind = step.type;
        if (said?.kind !== kind) speak();
        said = said
          ? { ...said, text: `${said.text}\n${step.text}` }
          : { kind, text: step.text, at };
        return;
      }
      speak();
      if (step.type === "question" || step.type === "error") {
        const text = step.type === "question" ? step.text : step.message;
        add({ kind: step.type, text: cut(coverLines(text)) });
        return;
      }
      if (step.type === "end" || done.has(step.id)) return;
      const what =
        step.type === "command"
          ? step.command
              .replaceAll(`${folder}/`, "")
              .replaceAll(`${around}/`, "")
          : step.path.startsWith(`${folder}/`)
            ? step.path.slice(folder.length + 1)
            : step.path;
      const entry: Entry = { kind: step.type, text: cut(coverLines(what)) };
      const before = open.get(step.id);
      if (step.status === "running") {
        if (!before) open.set(step.id, { from: Date.now(), entry });
        return;
      }
      open.delete(step.id);
      done.add(step.id);
      const exit = step.type === "command" ? step.exitCode : undefined;
      add({
        ...entry,
        failed: step.status === "failed" || !!exit,
        ...(before ? { seconds: (Date.now() - before.from) / 1000 } : {}),
        ...(step.type === "command" && step.output
          ? shorten(coverLines(step.output.replace(ownNoise, "")))
          : {}),
      });
    },
  };
}

export interface StoryOptions {
  /** The data folder of the runner. */
  data: string;
  server: Pick<ServerClient, "keepCheckpoint" | "keepRunSteps">;
  git: Pick<Git, "fileChanges" | "changes" | "base">;
  /** How often what is new is sent. */
  every: number;
  /** A time without the server that is longer than this gets a step. */
  gap: number;
  /** How many steps of a job may wait. */
  most?: number;
  log: (text: string) => void;
}

export function createStories(options: StoryOptions) {
  const { server, git, log } = options;
  const most = options.most ?? 20_000;
  const folder = join(options.data, "runs-of-jobs");
  const file = (jobId: string) => {
    if (!/^[\w-]+$/.test(jobId)) throw new Error("This is not a job.");
    return join(folder, `${jobId}.json`);
  };
  const logs = new Map<string, Promise<Log>>();
  /** The deliveries that are being worked on. */
  const open = new Map<string, Sender>();
  let closed = false;
  const reason = (error: unknown) =>
    error instanceof Error ? error.message : String(error);

  const load = (jobId: string, delivery: number) => {
    let found = logs.get(jobId);
    if (!found) {
      found = (async () => {
        const text = await readFile(file(jobId), "utf8").catch(() => undefined);
        let kept: Kept | undefined;
        try {
          kept = text ? JSON.parse(text) : undefined;
        } catch {
          log("The steps of a job could not be read.");
        }
        return {
          kept: kept ?? {
            last: 0,
            unsent: [],
            dropped: 0,
            checkpoints: [],
            begun: {},
            saved: {},
            ...(delivery > 1 ? { askFirst: true } : {}),
          },
          changed: false,
          writing: Promise.resolve(),
        };
      })();
      logs.set(jobId, found);
    }
    return found;
  };

  const write = (jobId: string, one: Log) => {
    one.writing = one.writing.then(async () => {
      if (!one.changed || one.gone) return;
      one.changed = false;
      try {
        await mkdir(folder, { recursive: true, mode: 0o700 });
        await replace(file(jobId), JSON.stringify(one.kept));
      } catch (error) {
        one.changed = true;
        log(`The steps of a job could not be kept: ${reason(error)}`);
      }
    });
    return one.writing;
  };

  /** Too many wait: the oldest go, and the numbers close up. */
  const trim = (one: Log) => {
    const { unsent } = one.kept;
    // Not while some are on their way: their numbers have to stay.
    if (unsent.length <= most || one.sending) return;
    const first = unsent[0] as RunStep;
    const noted = one.kept.dropped > 0 && first.kind === "connection";
    if (noted) unsent.shift();
    const gone = unsent.splice(0, unsent.length - most + 1 + (most >> 5));
    one.kept.dropped = (noted ? one.kept.dropped : 0) + gone.length;
    unsent.unshift({
      number: first.number,
      delivery: first.delivery,
      at: first.at,
      kind: "connection",
      text: `${one.kept.dropped} steps are missing here. Too many waited for the server.`,
    });
    unsent.forEach((step, i) => {
      step.number = first.number + i;
    });
    one.kept.last = first.number + unsent.length - 1;
  };

  const append = (one: Log, delivery: number, entry: Entry) => {
    one.kept.unsent.push({
      number: ++one.kept.last,
      delivery,
      ...entry,
      at: entry.at ?? new Date().toISOString(),
    });
    one.changed = true;
    trim(one);
  };

  const reached = (one: Log, delivery: number, there: boolean) => {
    const since = one.kept.awaySince;
    if (!there) {
      if (since !== undefined) return;
      one.kept.awaySince = Date.now();
      one.changed = true;
      return;
    }
    if (since === undefined) return;
    delete one.kept.awaySince;
    one.changed = true;
    const gap = Date.now() - since;
    if (gap <= options.gap) return;
    const seconds = Math.round(gap / 1000);
    const long =
      seconds < 120
        ? `${seconds} seconds`
        : `${Math.round(seconds / 60)} minutes`;
    append(one, delivery, {
      kind: "connection",
      text: `The server could not be reached for ${long}. The steps of that time came later.`,
      seconds,
    });
  };

  const checkpointOf = async (
    { before, ...waiting }: Waiting,
    delivery: number,
    /** The commit the job began with on this computer. */
    begun: string | undefined,
  ): Promise<NewCheckpoint> => {
    const { repositoryId, commit } = waiting;
    // Main may have moved on since the branch began. What others did there
    // is not part of this work.
    const from =
      (await git.base(repositoryId, waiting.from, commit)) ?? waiting.from;
    const one = { ...waiting, from };
    const changed =
      begun &&
      new Set(
        (await git.changes(repositoryId, begun, commit)).map(({ path }) =>
          cover(path),
        ),
      );
    const describe = async (context?: number) => {
      const changes = (from: string) =>
        git.fileChanges(one.repositoryId, from, one.commit, mostFiles, context);
      const all = await changes(one.from);
      const since = new Map<string, string>();
      if (before)
        for (const { file, patch } of (await changes(before)).files)
          if (patch) since.set(file.path, patch);
      const files: FilePatch[] = all.files.map((entry) => {
        const sinceLast = since.get(entry.file.path);
        const own = !changed || changed.has(entry.file.path);
        return { ...entry, own, ...(sinceLast ? { sinceLast } : {}) };
      });
      return { files, total: all.total };
    };
    const { files, total } = await describe();
    if (total > mostFiles)
      log(`Only ${mostFiles} of ${total} changed files are sent.`);
    const body = { ...one, delivery, files };
    let size = bytes(body);
    // A patch that is too long by itself may fit with fewer lines around.
    const missing = files.some(
      ({ file, patch }) => !patch && !file.binary && file.added + file.deleted,
    );
    if (size <= mostBytes && !missing) return body;

    const short = new Map(
      (await describe(3)).files.map((entry) => [entry.file.path, entry]),
    );
    const linesOf = (entry: FilePatch) => bytes(entry) - bytes(entry.file);
    const largest = () =>
      files
        .map((entry, i) => ({ i, size: linesOf(entry) }))
        .sort((a, b) => b.size - a.size);
    const put = (i: number, next: FilePatch) => {
      size += bytes(next) - bytes(files[i]);
      files[i] = next;
    };
    files.forEach((entry, i) => {
      const less = short.get(entry.file.path);
      if (!less) return;
      const patch = entry.patch ?? less.patch;
      const sinceLast = entry.sinceLast ?? less.sinceLast;
      put(i, {
        file: entry.file,
        own: entry.own,
        ...(patch ? { patch } : {}),
        ...(sinceLast ? { sinceLast } : {}),
      });
    });
    // First fewer lines around the changes, for the largest files.
    for (const { i } of largest()) {
      if (size <= mostBytes) break;
      const less = short.get((files[i] as FilePatch).file.path);
      if (less) put(i, less);
    }
    // Only then no lines at all.
    for (const { i } of largest()) {
      if (size <= mostBytes) break;
      const { file, own } = files[i] as FilePatch;
      put(i, { file, own });
    }
    while (bytes(body) > mostBytes) files.splice(-100);
    return body;
  };

  /** Sends what waits, one request after the other, until nothing is left. */
  const post = async (sender: Sender, one: Log) => {
    const { jobId, delivery, token } = sender;
    const { kept } = one;
    const steps = (some: RunStep[]) =>
      server.keepRunSteps(jobId, token, { delivery, steps: some });
    // A checkpoint that cannot be made is tried again the next time.
    let unmade = 0;
    while (!closed && !one.gone) {
      await write(jobId, one);
      const checkpoint = kept.checkpoints[unmade];
      if (!checkpoint && kept.unsent.length === 0) return;
      try {
        if (kept.askFirst) {
          const { upTo } = await steps([]);
          for (const step of kept.unsent) step.number += upTo;
          kept.last += upTo;
          delete kept.askFirst;
        } else if (checkpoint) {
          const body = await checkpointOf(
            checkpoint,
            delivery,
            kept.begun[checkpoint.repositoryId],
          ).catch((error) => {
            log(`A checkpoint could not be described: ${reason(error)}`);
            return undefined;
          });
          if (!body) {
            unmade++;
            continue;
          }
          await server.keepCheckpoint(jobId, token, body).catch((error) => {
            // It would not be taken another time either.
            if (error instanceof Refused && error.code === "invalid")
              kept.checkpoints.splice(unmade, 1);
            throw error;
          });
          kept.checkpoints.splice(unmade, 1);
        } else {
          const some: RunStep[] = [];
          let size = 0;
          for (const step of kept.unsent.slice(0, batch)) {
            size += bytes(step) + 1;
            if (size > mostBytes) break;
            some.push(step);
          }
          await steps(some);
          const sent = new Set(some);
          kept.unsent = kept.unsent.filter((step) => !sent.has(step));
        }
        one.changed = true;
        reached(one, delivery, true);
      } catch (error) {
        if (error instanceof Refused) {
          one.refused = delivery;
          reached(one, delivery, true);
          log(`The server did not take the steps of a job: ${error.message}`);
        } else {
          if (error instanceof Away) reached(one, delivery, false);
          log(`The steps of a job could not be sent: ${reason(error)}`);
        }
        return;
      }
    }
  };

  const send = async (sender: Sender) => {
    const one = await load(sender.jobId, sender.delivery);
    if (one.refused === sender.delivery) return write(sender.jobId, one);
    one.sending ??= post(sender, one)
      .catch((error) => log(reason(error)))
      .then(() => write(sender.jobId, one))
      .finally(() => {
        one.sending = undefined;
      });
    return one.sending;
  };

  const timer = setInterval(() => {
    for (const sender of open.values())
      send(sender).catch((error) => log(reason(error)));
  }, options.every);

  /** Never fails: what goes wrong here is only logged. */
  const change = async (
    jobId: string,
    delivery: number,
    what: (one: Log) => void,
  ) => {
    try {
      const one = await load(jobId, delivery);
      what(one);
      await write(jobId, one);
    } catch (error) {
      log(`The steps of a job could not be kept: ${reason(error)}`);
    }
  };

  return {
    /** From now on what is new in this delivery is sent again and again. */
    async start(sender: Sender) {
      await load(sender.jobId, sender.delivery);
      open.set(sender.jobId, sender);
    },
    /** The delivery is over. What waits goes with its reports. */
    stop: (jobId: string) => void open.delete(jobId),
    /** Adds a step. Only for a job that was started or changed here. */
    async add(jobId: string, delivery: number, entry: Entry) {
      try {
        const one = await load(jobId, delivery);
        append(one, delivery, entry);
      } catch (error) {
        log(reason(error));
      }
    },
    /** The commit the folder of a repository was made from. */
    begin: (
      jobId: string,
      delivery: number,
      repositoryId: string,
      commit: string,
    ) =>
      change(jobId, delivery, (one) => {
        if (one.kept.begun[repositoryId]) return;
        one.kept.begun[repositoryId] = commit;
        one.changed = true;
      }),
    /** A commit of the work. It counts once, and only when it is new. */
    saved: (
      jobId: string,
      delivery: number,
      repositoryId: string,
      commit: string,
      from?: string,
    ) =>
      change(jobId, delivery, (one) => {
        const { begun, saved, checkpoints } = one.kept;
        const before = saved[repositoryId];
        if (commit === (before ?? begun[repositoryId])) return;
        const start = from || begun[repositoryId];
        if (!start) return;
        saved[repositoryId] = commit;
        checkpoints.push({
          delivery,
          repositoryId,
          from: start,
          commit,
          ...(before ? { before } : {}),
        });
        append(one, delivery, {
          kind: "checkpoint",
          text: "The work was saved.",
        });
      }),
    /** Whether the server answered, as far as others have asked it. */
    async reached(jobId: string, delivery: number, there: boolean) {
      try {
        reached(await load(jobId, delivery), delivery, there);
      } catch (error) {
        log(reason(error));
      }
    },
    /** Sends what waits, for at most this long. */
    async send(sender: Sender, longest: number) {
      let timer: NodeJS.Timeout | undefined;
      await Promise.race([
        send(sender).catch((error) => log(reason(error))),
        new Promise<void>((done) => {
          timer = setTimeout(done, longest);
        }),
      ]);
      clearTimeout(timer);
    },
    /** The job is over. */
    async remove(jobId: string) {
      open.delete(jobId);
      const found = logs.get(jobId);
      logs.delete(jobId);
      try {
        const one = await found;
        if (one) {
          one.gone = true;
          await one.writing;
        }
        await rm(file(jobId), { force: true });
      } catch (error) {
        log(reason(error));
      }
    },
    async close() {
      clearInterval(timer);
      open.clear();
      for (const [jobId, found] of logs) {
        const one = await found;
        await write(jobId, one);
        await one.writing;
      }
      closed = true;
    },
  };
}
