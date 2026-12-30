// Lets the agents of the sample look busy, and answers when a person takes over
// one of them. No agent runs and no file is touched. Never released.
import { randomUUID } from "node:crypto";
import type {
  ByHandFile,
  ByHandReport,
  RunList,
  RunRow,
} from "@asmodeus/contracts";
import { Away, type createServerClient, Refused } from "../src/jobs/server.ts";

/** The one request that the real runner does not have. */
export const readRuns = async (url: string, session: string) => {
  const response = await fetch(new URL("/runs", url), {
    headers: { Authorization: `Bearer ${session}` },
    redirect: "error",
    signal: AbortSignal.timeout(20_000),
  }).catch(() => undefined);
  if (!response?.ok) throw new Away("The runs cannot be read.");
  return (await response.json()) as RunList;
};

/** The sample data gives this token to each of its jobs. */
const token = "sample";

const does: Partial<Record<RunRow["stage"], string[]>> = {
  discovery: ["Comparing how others solve it", "Reading the notes of support"],
  prd: ["Drafting the requirements", "Checking the wording of section 4"],
  map: ["Placing the new screens"],
  screens: ["Grouping the options", "Drawing the empty state"],
  plan: ["Splitting the work into tasks"],
  build: ["Reading the code around it", "Writing the change", "Running tests"],
  review: ["Reading the changes", "Looking for cases without a test"],
  testing: ["Trying it out", "Checking the amounts"],
};

export const noFolder =
  "This is the sample: there is no folder to open. The changed files and the tests are made up.";
const files: ByHandFile[] = [
  {
    path: "src/refunds/service.ts",
    how: "changed",
    outside: false,
    protected: false,
  },
  {
    path: "src/refunds/service.test.ts",
    how: "added",
    outside: false,
    protected: false,
  },
];
const failing = "a payment that does not exist";

export type SampleServer = Pick<
  ReturnType<typeof createServerClient>,
  "renew" | "report" | "byHand" | "reportByHand" | "take"
> & { runs(): Promise<RunList> };

export function createAtWork(options: {
  server: SampleServer;
  log: (text: string) => void;
  every?: number;
  /** How long a made-up step takes. */
  step?: number;
}) {
  const { server, log, every = 1000, step = 2500 } = options;
  const began = Date.now();
  /** The tokens of jobs that this runner took itself. */
  const taken = new Map<string, string>();
  /** When a job was first seen in a state. */
  const seen = new Map<string, number>();
  const since = (key: string) => {
    if (!seen.has(key)) seen.set(key, Date.now());
    return Date.now() - (seen.get(key) as number);
  };

  const work = async (run: RunRow, delivery: number, index: number) => {
    const minutes = (Date.now() - began) / 60_000;
    const steps = does[run.stage] ?? ["Working"];
    const at = Math.floor(minutes * 3 + index) % steps.length;
    await server.renew(
      run.jobId,
      delivery,
      taken.get(run.jobId) ?? token,
      undefined,
      {
        doing: steps[at] as string,
        usage: [
          {
            provider: index % 3 ? "claude" : "codex",
            model: index % 3 ? "claude-sonnet-5-5" : "gpt-5",
            size: run.size,
            input: Math.round(20_000 + index * 9000 + minutes * 6000),
            output: Math.round(2000 + index * 700 + minutes * 500),
            usd: 0.18 + index * 0.14 + minutes * 0.02,
            howKnown: "reported",
            coveredByPlan: false,
          },
        ],
      },
    );
  };

  const byHand = async (computer: string) => {
    for (const { job } of await server.byHand(computer)) {
      const hand = job.byHand;
      if (!hand) continue;
      const report = (body: ByHandReport) => server.reportByHand(job.id, body);
      const waited = since(`${job.id} ${hand.since} ${hand.state}`);
      if (hand.state === "stopping" && !job.brokeOff) {
        if (!hand.atOnce && waited < step) continue;
        const from = { jobId: job.id, delivery: job.delivery };
        await server.report({
          ...from,
          token: taken.get(job.id) ?? token,
          send: "broke-off",
          body: {
            commandId: randomUUID(),
            ...from,
            why: "taken_over",
            reason: "A person took this over.",
            usage: [],
          },
        });
      } else if (hand.state === "handing_back") {
        if (waited >= step / 2) await report({ saved: true });
      } else if (hand.state === "stopping" || hand.state === "open") {
        const key = `${job.id} ${hand.since} opened ${hand.opens}`;
        if (!seen.has(key)) {
          await report({ opened: hand.opens, problem: noFolder });
          since(key);
        } else if (hand.state === "open" && !hand.files.length) {
          if (waited >= step) await report({ files });
        } else if (hand.tests?.outcome === "wanted") {
          await report({
            tests: {
              outcome: "failed",
              failed: [failing],
              happened: "1 of 13 tests failed.",
            },
          });
        }
      }
    }
  };

  const deliveries = new Map<string, number>();
  /** The computers on which a person took something over. */
  const mine = new Set<string>();
  const round = async () => {
    const { runs } = await server.runs();
    for (const run of runs)
      if (run.byHand && run.computer) mine.add(run.computer);
    const working = runs.filter((run) => run.state === "working");
    for (const [index, run] of working.entries())
      await work(run, deliveries.get(run.jobId) ?? 1, index);
    for (const computer of mine) {
      await byHand(computer);
      // What was handed back goes on. Nothing else waits in the sample.
      const next = await server.take(computer, []);
      if (next) {
        taken.set(next.job.id, next.token);
        deliveries.set(next.job.id, next.job.delivery);
      }
    }
  };

  let timer: NodeJS.Timeout | undefined;
  let closed = false;
  let running: Promise<void> = Promise.resolve();
  const next = () => {
    running = round()
      .catch((error) => {
        // It is asked again soon, and a job may have ended in between.
        if (!(error instanceof Away || error instanceof Refused))
          log(String(error));
      })
      .then(() => {
        if (!closed) timer = setTimeout(next, every);
      });
  };
  next();
  return {
    async close() {
      closed = true;
      clearTimeout(timer);
      await running;
    },
  };
}
