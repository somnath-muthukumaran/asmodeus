// A pretend runner. It takes jobs and hands in what was recorded, with the same
// requests as the real one, so that the sample moves on without an agent.
//
//   node play.ts --url http://127.0.0.1:4700 --session-file <data folder>/session
import { randomUUID } from "node:crypto";
import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs } from "node:util";
import type {
  HandInCommand,
  JobDelivery,
  TakeJob,
  Usage,
} from "@asmodeus/contracts";

/** One recorded run: what a delivery handed in, how long it took, its use. */
export interface Recording {
  stage: string;
  /** Which of the jobs of the stage, such as the second reader. */
  copy?: string;
  seconds: number;
  handover: HandInCommand["handover"];
  documents?: HandInCommand["documents"];
  usage: Usage[];
}

/** The computers whose jobs the sample leaves for this program. */
export const computers = ["Priya's laptop", "Niklaus's laptop"];

export const recordings = (): Recording[] =>
  globSync(join(import.meta.dirname, "runs/*.json")).map(
    (file) => JSON.parse(readFileSync(file, "utf8")) as Recording,
  );

const versions = { base: "1", skills: "1", rules: "1" };

/**
 * Plays every job that there is a recording for, also those that follow from
 * it. Returns the stages it handed in.
 */
export async function play(options: {
  url: string;
  session: string;
  /** How much of the recorded time to wait. */
  speed?: number;
}) {
  const post = async (path: string, body: unknown, token?: string) => {
    const response = await fetch(new URL(path, options.url), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${options.session}`,
        ...(token ? { "Job-Token": token } : {}),
      },
      body: JSON.stringify(body),
    });
    if (!response.ok)
      throw new Error(`${path}: ${response.status} ${await response.text()}`);
    return response.status === 204 ? undefined : response.json();
  };
  const all = recordings();
  const played: string[] = [];
  for (const computer of computers) {
    // Jobs without a recording stay where they are.
    const working: string[] = [];
    for (;;) {
      const delivery = (await post("/jobs/take", {
        computer,
        working,
        versions,
      } satisfies TakeJob)) as JobDelivery | undefined;
      if (!delivery) break;
      const { job, stageRun, token } = delivery;
      const recorded = all.find(
        (one) => one.stage === stageRun.stage && one.copy === job.copy,
      );
      working.push(job.id);
      if (!recorded) continue;
      await sleep(recorded.seconds * 1000 * (options.speed ?? 0));
      await post(
        "/commands/hand-in",
        {
          commandId: randomUUID(),
          jobId: job.id,
          delivery: job.delivery,
          versions,
          checks: [],
          handover: recorded.handover,
          documents: recorded.documents ?? [],
          usage: recorded.usage,
        } satisfies HandInCommand,
        token,
      );
      played.push(job.copy ? `${stageRun.stage} ${job.copy}` : stageRun.stage);
    }
  }
  return played;
}

if (import.meta.main) {
  const { values } = parseArgs({
    options: {
      url: { type: "string" },
      "session-file": { type: "string" },
    },
  });
  if (!values.url || !values["session-file"])
    throw new Error("play --url <server> --session-file <file>");
  const session = readFileSync(values["session-file"], "utf8").trim();
  const played = await play({ url: values.url, session, speed: 0.01 });
  console.log(played.length ? `Handed in: ${played.join(", ")}` : "No job.");
}
