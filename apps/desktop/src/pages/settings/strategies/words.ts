// What a strategy means in plain words. Everything is read from its lines, so
// that it is also right for an own strategy and for one that was changed.
import {
  decisionDefaults,
  type GateKey,
  type GateMode,
  type StageDepth,
  type Strategy,
  type StrategyRow,
  type StrategyStages,
  strategyDefaults,
} from "@asmodeus/contracts";
import { dollars, limit } from "../../../parts/decision/money.ts";

type StageKey = keyof StrategyStages;

export const depths: Record<StageDepth, string> = {
  full: "Full",
  light: "Light",
  off: "Off",
};

const usual = strategyDefaults.stages;
const nameOf = (key: string) => usual.find((s) => s.key === key)?.name ?? key;

/** The gates of an idea, by the stage whose documents they are about. */
const gates = strategyDefaults.gates.flatMap(({ key, name, after }) =>
  key === "accept" ? [] : [{ key, name, stage: after as StageKey }],
);

export const gateModes: { value: GateMode; label: string; note: string }[] = [
  {
    value: "person",
    label: "A person",
    note: "It waits in Inbox for a yes",
  },
  {
    value: "auto",
    label: "Goes on by itself",
    note: "A second reader checks it, and it goes on",
  },
];

export const tries = [
  { value: "every", label: "Every ticket", note: "The safest way" },
  {
    value: "risky_and_last",
    label: "The risky ones and the last",
    note: "Money, sign-in and data, and the last one with everything in it",
  },
  {
    value: "risky",
    label: "Only the risky ones",
    note: "Money, sign-in and data. What changes nothing you can see goes into main by itself",
  },
];
const triesText = (s: Strategy) =>
  tries.find((t) => t.value === s.tries)?.label ?? "The result, once";

const reviewText: Record<number, string> = {
  3: "Three Reviewers",
  1: "One Reviewer",
  0: "No review",
};
const testText: Record<Strategy["tests"], string> = {
  all: "A test for every check",
  critical: "Tests for the critical checks",
  main_path: "The main path",
  none: "No tests",
};
const readerText: Record<Strategy["documentReader"], string> = {
  always: "Always",
  when_auto: "When nobody else reads it",
  never: "Never",
};
const walkText: Record<Strategy["walk"], string> = {
  every: "For every ticket that is not small and safe",
  risky: "For risky tickets",
  never: "No",
};

/** What a person chooses under Quality, with the words of each choice. */
export const choices = {
  review: [
    {
      value: "3",
      label: "Three Reviewers",
      lines: [
        "Does it do what was asked, is it safe, is it well built: one Reviewer for each question",
      ],
    },
    {
      value: "1",
      label: "One Reviewer",
      lines: [
        "All three questions in one pass. Three Reviewers when it touches money, sign-in or data",
      ],
    },
    {
      value: "0",
      label: "No review",
      lines: ["Only for work that stays out of main"],
    },
  ],
  tests: [
    { value: "all", lines: ["With the proof for each one"] },
    { value: "critical", lines: ["Money, sign-in and data"] },
    { value: "main_path", lines: ["It starts and the main path works"] },
    { value: "none", lines: ["Only for work that stays out of main"] },
  ].map((o) => ({ ...o, label: testText[o.value as Strategy["tests"]] })),
  lands: [
    {
      value: "main",
      label: "Main",
      lines: ["After your yes, one repository after the other"],
    },
    {
      value: "proto",
      label: "Its own branch, never main",
      lines: [
        "One note and one build in place of the documents. Promote it to reach main",
      ],
    },
    {
      value: "throw",
      label: "A branch that is thrown away",
      lines: ["One note and one build. You get an answer, not a product"],
    },
  ],
  reader: [
    {
      value: "always",
      label: "Always",
      lines: ["It reads every document before you do"],
    },
    {
      value: "when_auto",
      label: "When nobody else reads it",
      lines: ["It reads what goes on by itself"],
    },
    {
      value: "never",
      label: "Never",
      lines: ["Only when every document waits for a yes"],
    },
  ],
};

export const alwaysOn = [
  "Secrets are never read or written",
  "Agents work in a closed space",
  "Reading outside the project asks a person",
  "The work stops at the limit and asks",
  "Nothing gets into main without a review",
  "A change that you can see waits for a person who looked at it",
  "Money, sign-in, personal data, migrations and changes that break an agreement between repositories get three Reviewers and wait for a yes",
];

export type StageLine = {
  key: StageKey | "tests" | "review" | "testing";
  name: string;
  depth: StageDepth;
  note: string;
  agents: string[];
  /** The gate that belongs to it, while it is not skipped. */
  gate?: { key: GateKey; name: string; text: string; waits: boolean };
  differs: boolean;
};

const noted = (depth: StageDepth, light: string | undefined) =>
  ({ full: "Full", light: `Light: ${light}`, off: "Skipped" })[depth];

/** The table of stages. `careful` is what the marks compare it with. */
export function stageLines(s: Strategy, careful?: Strategy): StageLine[] {
  const main = s.lands === "main";
  const lines = usual.flatMap((stage): StageLine[] => {
    const base = { key: stage.key, name: stage.name, agents: stage.agents };
    const own = (depth: StageDepth, note: string) => ({
      ...base,
      depth,
      note,
      differs: false,
    });
    switch (stage.key) {
      case "review": {
        const n = s.reviewers.normal;
        const depth = n === 0 ? "off" : n === 1 ? "light" : "full";
        return [own(depth, reviewText[n] ?? `${n} Reviewers`)];
      }
      case "testing": {
        const depth = { every: "full", risky: "light", never: "off" } as const;
        const line = own(
          depth[s.walk],
          {
            every: "The Tester runs all tests and opens the app",
            risky: "All tests run. The Tester opens the app for risky tickets",
            never: "The tests run. Nobody but you opens the app",
          }[s.walk],
        );
        return [
          {
            ...line,
            gate: {
              key: "accept",
              name: "Try and accept",
              text: triesText(s),
              waits: true,
            },
          },
        ];
      }
      case "release":
        return [
          own(
            s.stages.release,
            main ? "After your yes" : "The work stays on its own branch",
          ),
        ];
      case "build": {
        const test = own(
          s.tests === "all" ? "full" : s.tests === "none" ? "off" : "light",
          testText[s.tests],
        );
        const tests: StageLine = {
          ...test,
          key: "tests",
          name: "Tests",
          agents: main ? ["tester"] : ["builder"],
        };
        const build = own(
          s.stages.build,
          noted(s.stages.build, stage.lightMeans),
        );
        return [tests, { ...build, agents: ["builder"] }];
      }
    }
    const depth = s.stages[stage.key];
    const note =
      depth === "off" && s.note
        ? "One note takes its place"
        : noted(
            depth,
            stage.lightMeans?.replace(/^./, (c) => c.toLowerCase()),
          );
    const line = own(depth, note);
    const gate = gates.find((g) => g.stage === stage.key);
    if (!gate || depth === "off") return [line];
    const waits = s.gates[gate.key] === "person";
    return [
      {
        ...line,
        gate: {
          key: gate.key,
          name: gate.name,
          waits,
          text: waits ? "A person" : "Goes on by itself",
        },
      },
    ];
  });
  if (!careful) return lines;
  const other = stageLines(careful);
  return lines.map((line) => {
    const same = other.find((o) => o.key === line.key);
    return {
      ...line,
      differs:
        same?.depth !== line.depth || same.gate?.text !== line.gate?.text,
    };
  });
}

/** What of the documents is short or left out. */
function documentText(s: Strategy) {
  if (s.note) return "One note";
  const parts = (["discovery", "prd", "ux", "slicing"] as const).map(
    (key) => [key, s.stages[key]] as const,
  );
  const named = (depth: StageDepth) =>
    parts.filter(([, d]) => d === depth).map(([key]) => nameOf(key));
  const short = named("light");
  const none = named("off");
  if (short.length === parts.length) return "All, in short";
  if (!short.length && !none.length) return "All, in full";
  return [
    short.length && `Short: ${short.join(", ")}`,
    none.length && `None: ${none.join(", ")}`,
  ]
    .filter(Boolean)
    .join(". ");
}

const gateWords: Record<GateMode, string> = {
  person: "Waits for a yes",
  auto: "Goes on by itself",
  none: "No gate",
};

const signers = (gate: GateKey, alone: boolean) => {
  const one = decisionDefaults.decisions.find((d) => d.key === gate);
  return !alone && one?.rule === "each role signs" ? one.roles.length : 1;
};

/** How many times people say yes, in the example of an idea with five tickets. */
export function yeses(s: Strategy, alone: boolean): number {
  const waits = gates.filter((g) => s.gates[g.key] === "person");
  const documents = waits.reduce((sum, g) => sum + signers(g.key, alone), 0);
  // A prototype is one build, and one yes ends it.
  const tried = { every: 5, risky_and_last: 2, risky: 1, result: 0 }[s.tries];
  const result = s.tries === "result" ? 1 : tried * signers("accept", alone);
  // The first one starts the idea.
  return 1 + documents + result;
}

// The same example: dollars and minutes of the built-in ones, and how much of
// the work each stage is. Another strategy is worked out from the one it was
// made from.
const example: Record<string, [usd: number, minutes: number]> = {
  production: [28, 156],
  mvp: [21, 138],
  prototype: [2, 34],
  spike: [1, 19],
};
const share: Record<StageKey, number> = {
  discovery: 1,
  prd: 1.5,
  ux: 2,
  slicing: 0.8,
  plan: 2,
  build: 6,
  release: 0.6,
};
const testShare = { all: 3, critical: 1.5, main_path: 0.5, none: 0 };

function work(s: Strategy) {
  let sum = testShare[s.tests] + s.reviewers.normal * 1.1;
  for (const [key, part] of Object.entries(share)) {
    const depth = s.stages[key as StageKey];
    sum += depth === "full" ? part : depth === "light" ? part / 2 : 0;
  }
  return sum;
}

export function estimate(s: Strategy, base: string) {
  const first = strategyDefaults.strategies[base] as Strategy;
  const [usd, minutes] = example[base] as [number, number];
  const times = work(s) / work(first);
  return { usd: usd * times, minutes: minutes * times };
}

export const price = (usd: number) =>
  `about ${dollars(Math.max(1, Math.round(usd)))}`;
export const duration = (minutes: number) =>
  minutes < 60
    ? `about ${Math.round(minutes)} min`
    : `about ${(minutes / 60).toFixed(1).replace(".0", "")} h`;

export type CompareRow = { name: string; text: (row: StrategyRow) => string };

/** All lines of the comparison. The last three are the example. */
export function compareRows(alone: boolean): CompareRow[] {
  const line = (name: string, text: (s: Strategy) => string): CompareRow => ({
    name,
    text: (row) => text(row.strategy),
  });
  return [
    line("Documents", documentText),
    ...gates.map((gate) =>
      line(gate.name, (s) => gateWords[s.gates[gate.key]]),
    ),
    line(alone ? "You try" : "A person tries", triesText),
    line("Reviewers, normal ticket", (s) =>
      String(s.reviewers.normal || "None"),
    ),
    line("Reviewers, risky ticket", (s) => String(s.reviewers.risky || "None")),
    line("A second reader for documents", (s) => readerText[s.documentReader]),
    line("Tests", (s) => testText[s.tests]),
    line("The Tester opens the app", (s) => walkText[s.walk]),
    line(
      "Can reach main",
      (s) =>
        ({ main: "Yes", proto: "After you promote it", throw: "Never" })[
          s.lands
        ],
    ),
    line("Limit for a ticket", (s) => limit(s.ticketBudgetUSD)),
    line("Agents at once", (s) => String(s.copiesAtOnce)),
    line(alone ? "Your yeses" : "Yeses from people", (s) =>
      String(yeses(s, alone)),
    ),
    {
      name: "Price",
      text: (r) => price(estimate(r.strategy, r.base).usd),
    },
    {
      name: "Agent time",
      text: (r) => duration(estimate(r.strategy, r.base).minutes),
    },
  ];
}

/** What a strategy leaves out, as sentences. */
export function notDone(s: Strategy): string {
  const out: string[] = [];
  const main = s.lands === "main";
  if (s.reviewers.normal === 0) out.push("Nobody reviews the code.");
  if (s.reviewers.normal === 1)
    out.push("Only one Reviewer reads a normal ticket.");
  if (s.tests !== "all")
    out.push(
      {
        critical: "Only the critical checks have tests.",
        main_path: "Only the main path is tested.",
        none: "Nothing is tested.",
      }[s.tests],
    );
  if (main && s.stages.ux === "off")
    out.push("Nobody looks at the screens before they are built.");
  const alone = gates.filter((g) => s.gates[g.key] === "auto");
  if (alone.length)
    out.push(
      `No person reads ${alone.map((g) => `“${g.name}”`).join(" and ")}. A second reader checks it instead.`,
    );
  if (main && s.tries !== "every")
    out.push(
      "A ticket that changes nothing you can see can go into main before you try it.",
    );
  if (main && s.walk === "never")
    out.push("The Tester does not open the running app.");
  if (s.lands === "proto")
    out.push("It cannot go into main until it is promoted.");
  if (s.lands === "throw") out.push("Nothing is kept unless you promote it.");
  out.push(
    main
      ? "It does not put the work live, and it cannot promise that there are no mistakes left."
      : "It answers a question, and is no product.",
  );
  return out.join(" ");
}

const rank = { full: 2, light: 1, off: 0 };
const testRank = { all: 3, critical: 2, main_path: 1, none: 0 };
const triesRank = { every: 3, risky_and_last: 2, risky: 1, result: 0 };
const readerRank = { always: 2, when_auto: 1, never: 0 };
const walkRank = { every: 2, risky: 1, never: 0 };
const lower = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);

/** Which checks stop and which start when work follows `next` in place of `now`. */
export function difference(now: Strategy, next: Strategy) {
  const stops: string[] = [];
  const starts: string[] = [];
  const say = (up: number, less: string, more: string) => {
    if (up < 0) stops.push(less);
    if (up > 0) starts.push(more);
  };
  for (const key of ["discovery", "prd", "ux", "slicing", "plan"] as const) {
    const name = nameOf(key);
    const [was, will] = [now.stages[key], next.stages[key]];
    say(
      rank[will] - rank[was],
      will === "off" ? `${name} no longer runs` : `${name} runs light`,
      was === "off" ? `${name} runs` : `${name} runs in full`,
    );
  }
  for (const { key, name } of gates) {
    const waits = (s: Strategy) => Number(s.gates[key] === "person");
    say(
      waits(next) - waits(now),
      `${name} no longer waits for a person`,
      `${name} waits for a person`,
    );
  }
  const tried = lower(triesText(next));
  say(
    triesRank[next.tries] - triesRank[now.tries],
    `A person tries less: ${tried}`,
    `A person tries more: ${tried}`,
  );
  const reviewed = lower(reviewText[next.reviewers.normal] ?? "");
  say(
    next.reviewers.normal - now.reviewers.normal,
    `Review drops to ${reviewed}`,
    `Review becomes ${reviewed}`,
  );
  say(
    next.reviewers.risky - now.reviewers.risky,
    "Risky tickets no longer get three Reviewers",
    "Risky tickets get three Reviewers",
  );
  const tested = lower(testText[next.tests]);
  say(
    testRank[next.tests] - testRank[now.tests],
    `Testing drops to ${tested}`,
    `Testing becomes ${tested}`,
  );
  const read = lower(readerText[next.documentReader]);
  say(
    readerRank[next.documentReader] - readerRank[now.documentReader],
    `A second reader checks documents less: ${read}`,
    `A second reader checks documents more: ${read}`,
  );
  const walked = lower(walkText[next.walk]);
  say(
    walkRank[next.walk] - walkRank[now.walk],
    `The Tester opens the app less: ${walked}`,
    `The Tester opens the app more: ${walked}`,
  );
  say(
    Number(next.lands === "main") - Number(now.lands === "main"),
    "Work no longer lands on main",
    "Work lands on main",
  );
  return { stops, starts };
}

/** What it is, in a few sentences. Of a changed one, also what differs. */
export function about(row: StrategyRow): string {
  const { strategy, base, edited } = row;
  const first = strategyDefaults.strategies[base] as Strategy;
  if (!strategy.custom && !edited) return strategy.about;
  const { stops, starts } = difference(first, strategy);
  const all = [...stops, ...starts];
  const intro = strategy.custom ? `Made from ${first.name}.` : strategy.about;
  if (!all.length)
    return strategy.custom ? `${intro} It checks the same.` : intro;
  return `${intro} ${strategy.custom ? "What differs" : "Changed here"}: ${all.join("; ")}.`;
}
