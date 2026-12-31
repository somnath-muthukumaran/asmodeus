// What the runner must not forget: the jobs it works on, and the reports that
// the server has not taken yet. All of it is one file, so that a job goes from
// one to the other in one moment. It holds the tokens of jobs, so only this
// person can read it.
import { mkdir, open, readFile, rename } from "node:fs/promises";
import { dirname, join } from "node:path";
import type {
  AccessWish,
  AgentQuestion,
  AskCommand,
  BlockedCommand,
  BreakReason,
  BrokeOffCommand,
  HandInCommand,
  JobDelivery,
  NewTest,
  RepositoryCommit,
  Usage,
  WrittenTests,
} from "@asmodeus/contracts";

import type { PlaceList } from "./samechange.ts";

/** What an agent made, without what the runner adds. */
export type Made = Omit<
  HandInCommand,
  "commandId" | "jobId" | "delivery" | "versions" | "commit" | "usage"
>;

export type Result =
  /** `commit` is only set by a merge, when it has moved main. */
  | ({ kind: "done"; commit?: string } & Made)
  | {
      kind: "ask";
      question: string;
      questions?: AgentQuestion[];
      reason: string;
      access?: AccessWish;
    }
  | { kind: "blocked"; reason: string; tried: string[] };

export interface Working {
  given: JobDelivery;
  /** The folder of this delivery. It is deleted with it. */
  dir: string;
  /** Tests the agent may not change. On the disk before it starts. */
  written?: WrittenTests[];
  /** Files that stay closed, also for a proposed text of rules. */
  closed?: string[];
  /** The places that the work is compared with. */
  list?: PlaceList;
  /** Set as soon as the agent is ready, so that nothing is paid for twice. */
  result?: Result;
  usage: Usage[];
}

/** What is needed to test a result on the commit the ticket gets. */
export interface Proving {
  stage: "tests" | "build";
  /** Where each repository started. */
  starts: RepositoryCommit[];
  newTests?: NewTest[];
  noTest?: string;
  /** Written tests that the agent had changed. */
  putBack?: string[];
  /** A person finished it. Then only the tests of the repository count. */
  byHand?: boolean;
}

interface Sender {
  jobId: string;
  delivery: number;
  token: string;
}

export type Report = Sender &
  (
    | {
        send: "hand-in";
        body: Omit<HandInCommand, "versions">;
        /**
         * Joined with the ticket and tested before it is sent, and accepted
         * afterwards.
         */
        code?: {
          repositoryId: string;
          itemId: string;
          commit: string;
          proof?: Proving;
        };
      }
    | { send: "ask"; body: AskCommand }
    | { send: "blocked"; body: BlockedCommand }
    | { send: "broke-off"; body: BrokeOffCommand }
  );

export interface Saved {
  working: Record<string, Working>;
  outbox: Report[];
}

export type { BreakReason };

/** Writes a file so that after a power cut it is the old or the new one. */
export async function replace(path: string, text: string) {
  const next = `${path}.next`;
  const file = await open(next, "w", 0o600);
  try {
    await file.writeFile(text);
    await file.sync();
  } finally {
    await file.close();
  }
  await rename(next, path);
  const folder = await open(dirname(path), "r");
  try {
    await folder.sync();
  } finally {
    await folder.close();
  }
}

export async function openState(data: string) {
  await mkdir(data, { recursive: true, mode: 0o700 });
  const path = join(data, "jobs.json");
  const text = await readFile(path, "utf8").catch((error) => {
    if (error.code === "ENOENT") return undefined;
    throw error;
  });
  // A file that cannot be read is not thrown away in silence.
  let now: Saved = text ? JSON.parse(text) : { working: {}, outbox: [] };
  let queue: Promise<unknown> = Promise.resolve();
  return {
    now: () => now,
    /** Changes a copy, and counts only when it is on the disk. */
    change(what: (saved: Saved) => void): Promise<void> {
      const done = queue.then(async () => {
        const next = structuredClone(now);
        what(next);
        await replace(path, JSON.stringify(next));
        now = next;
      });
      queue = done.catch(() => {});
      return done;
    },
  };
}

export type State = Awaited<ReturnType<typeof openState>>;
