// What an agent hands in. It ends its last message with one block of JSON. Code
// checks the shape, and builds the result field by field, so that nothing the
// agent adds on its own is ever taken over.
import type {
  CheckResult,
  Contested,
  DocumentType,
  Failure,
  Finding,
  HandedDocument,
  HandedScript,
  HandedTask,
  HandedTicket,
  Job,
  JobDelivery,
  LeftOut,
  MapRow,
  MenuScreen,
  NewTest,
  OwnDocument,
  PlaceSearch,
  RuleChange,
  SearchFor,
  StageKey,
} from "@asmodeus/contracts";
import { collect, type Drawing } from "../design/draw.ts";
import type { Judge } from "../jobs/samechange.ts";
import type { Result } from "../jobs/state.ts";
import type { Place } from "../jobs/worker.ts";
import type { Run, Step } from "../providers/types.ts";
import { coverAll } from "../sandbox/secrets.ts";
import { joined } from "./draft.ts";

/** What decides which answer is wanted. */
export interface Wanted {
  stage: StageKey;
  /** It only checks a document that another agent wrote. */
  second: boolean;
  /** A person wrote the document. The agent reads it and never writes it. */
  own?: boolean;
  /** The sections that were finished before the work was stopped. */
  draft?: string;
  /** What came back, in the order that the briefing numbers it. */
  failures: Failure[];
  /** What a review has to say yes or no to. */
  confirms: Confirms;
  /** A build that writes a repository, so it may propose new rules. */
  proposes?: boolean;
}

/** What the builder says, and a reviewer confirms or not. */
export interface Confirms {
  /** The screens that the agent draws, as files in its folder. */
  drawing?: Drawing;
  /** No new test makes sense. */
  noTest?: boolean;
  /** Nothing can be seen. */
  looksTheSame?: boolean;
  /** The numbers of the checks, which tests and their results are named by. */
  checks?: string[];
  /** The checks that are what a person asked for. The review judges each. */
  asked?: string[];
  /** The documents that a person wrote. */
  own?: OwnDocument[];
  /** The split says what happens to each part of a prototype. */
  promotes?: boolean;
  /** The screens of the app today. Left out when nobody knows them yet. */
  menu?: MenuScreen[];
  /** It works on a list of places, and measured by that list. */
  places?: boolean;
  /** An exact change is made by a script: the first one, or one more. */
  script?: "first" | "again";
  /** There are own agents that a plan can choose. */
  agents?: boolean;
}

/** Only what a review found can be contested, and only until it is final. */
export const mayContest = (point: Failure) =>
  point.check === "Review" && !point.final;

export const wanted = (
  job: Job,
  stage: StageKey,
  confirms: Confirms = {},
  draft?: string,
): Wanted => ({
  stage,
  ...(draft ? { draft } : {}),
  own: !!confirms.own?.some((one) => one === documents[stage]),
  second: job.copy === "Second reader",
  failures: job.failures,
  proposes: stage === "build" && !!job.repositoryId,
  // The reviewer of one point looks at nothing else.
  confirms: job.copy?.startsWith("One point:") ? {} : confirms,
});

const documents: Partial<Record<StageKey, DocumentType>> = {
  discovery: "brief",
  prd: "requirements",
  map: "screen_map",
  screens: "screen",
  slicing: "split",
  plan: "ticket_plan",
  tests: "tests",
  review: "findings",
  testing: "proof",
};
/** Stages whose document the agent writes itself. It changes no file. */
export const writes: StageKey[] = [
  "discovery",
  "prd",
  "map",
  "screens",
  "slicing",
  "plan",
];

const kinds = ["feature", "bug", "small_change"] as const;
const sizes = ["small", "standard", "strong"] as const;
const risks = [
  "money",
  "sign_in",
  "personal_data",
  "migration",
  "breaks_agreement",
] as const;
const changes = ["new", "changed"] as const;
const fromPrototype = ["keep", "change", "again"] as const;
const trusts = ["confirmed", "sourced", "assumed"] as const;
const outcomes = ["passed", "failed", "not_run"] as const;
/** Asked for are 500. */
const mostInABrief = 800;

const finding = `{"text": "...", "place": "file:line", "howToSee": "...", "blocks": true}`;

const aSearchOf = `"search": {"paths": ["src/**/*.ts"], "contains": "a regular expression that a line of each place fits, left out when every file of the paths is one", "gone": true}`;

/** The fields of a stage, as the agent is shown them. */
function fields(asked: Wanted): string[] {
  const { stage, second, own, confirms, failures, proposes } = asked;
  const check = confirms.checks?.[0];
  if (second) return [`"findings": [${finding}]`];
  const whole = own
    ? `"findings": [{"text": "what is missing or unclear, in one plain sentence", "blocks": false}]`
    : asked.draft
      ? `"content": "only what comes after the finished sections, as text"`
      : `"content": "the whole document as text"`;
  const content = `${whole}, "facts": [{"text": "...", "trust": "${trusts.join("|")}", "source": "optional"}]`;
  const oneOf = (all: readonly string[]) => all.join("|");
  const seen = `"risks": ["${oneOf(risks)}"]`;
  const by: Partial<Record<StageKey, string[]>> = {
    discovery: [content],
    prd: [
      content,
      `"points": [{"number": 1, "text": "..."}]`,
      `"screensChange": true`,
    ],
    map: [
      content,
      `"screens": [{"id": "S1", "name": "...", "change": "${oneOf(changes)}", "of": "only when it changes: the id of that screen of today", "under": "the id of the screen that it stands under", "why": "one plain line"}]`,
      ...(confirms.menu
        ? []
        : [
            `"menu": [{"id": "M1", "name": "...", "under": "the id of the screen above it, left out at the top"}]`,
          ]),
    ],
    screens: [content],
    slicing: [
      content,
      `"tickets": [{"key": "a", "title": "...", "kind": "${oneOf(kinds)}", "points": [1, 2], "screenIds": ["S1"], "needs": [], "repositoryIds": ["..."], "size": "${oneOf(sizes)}", "sizeReason": "...", "risks": ["${oneOf(risks)}"], "range": {"low": 1, "high": 2}${confirms.promotes ? `, "fromPrototype": "${oneOf(fromPrototype)}"` : ""}}]`,
    ],
    plan: [
      content,
      `"tasks": [{"key": "a", "title": "...", "part": "${oneOf(["BE", "WEB", "APP", "DATA", "DOCS", "TEST"])}", "repositoryId": "...", "files": ["..."], "dependsOn": []}] or, for the same change in many places, "batch": [{"repositoryId": "...", "part": "WEB", ${aSearchOf}, "shared": ["files that all places need, changed once at the end"]}]`,
      ...(confirms.agents
        ? [
            `"agents": ["the key of an agent of this team that fits"] (optional)`,
          ]
        : []),
    ],
    tests: [
      `"newTests": [{"file": "path in the repository", "failsWith": "words copied exactly from one line of the output, that show the expected reason", "check": "AC1"}]`,
    ],
    build: [
      ...(confirms.script
        ? [
            `"script": {"text": "the whole script", ${aSearchOf}}${confirms.script === "again" ? " (only when a script has to run again)" : ""}`,
          ]
        : []),
      ...(confirms.script || confirms.places
        ? [
            `"leftOut": [{"file": "a place that stays as it is", "reason": "why, in one plain sentence"}]`,
          ]
        : []),
      ...(confirms.places
        ? []
        : [
            `"newTests": [{"file": "path in the repository", "failsWith": "words copied exactly from one line of the output"${check ? `, "check": "${check}"` : ""}}] or "noTest": "why no new test makes sense"`,
          ]),
      `"looksTheSame": "whenever nobody can see a difference on a screen, such as a clean-up or more speed: what changed, with the numbers before and after. Leave it out when anything looks or behaves differently for a person"`,
      seen,
      ...(proposes
        ? [
            `"ruleChanges": [{"path": "AGENTS.md", "text": "the complete new text of the file", "why": "one plain sentence"}] (optional, only for files with rules)`,
          ]
        : []),
      ...(failures.some(mayContest)
        ? [
            `"contested": [{"number": 1, "reason": "why that point is wrong"}] (optional)`,
          ]
        : []),
    ],
    review: [
      `"findings": [${finding}]`,
      ...(confirms.asked?.length
        ? [
            `"checks": [${confirms.asked.map((one) => `{"check": "${one}", "outcome": "${oneOf(outcomes)}", "expected": "if failed", "happened": "if failed", "reason": "if not_run"}`).join(", ")}]`,
          ]
        : []),
      ...(confirms.noTest ? [`"noTestConfirmed": true`] : []),
      ...(confirms.looksTheSame ? [`"looksTheSameConfirmed": true`] : []),
      seen,
    ],
    testing: [
      `"checks": [{"check": "${check ?? "AC1"}", "outcome": "${oneOf(outcomes)}", "expected": "if failed", "happened": "if failed", "log": "if failed", "reason": "if not_run"}]`,
    ],
  };
  return by[stage] ?? [];
}

/** Read by people as well, who may never have seen code. */
const doneOf: Partial<Record<StageKey, string>> = {
  build:
    "what is different now for a person who uses it, in plain words: no file names, no commands",
  review:
    "first one sentence for a person who does not read code: what is different now when they use it. Then what you looked at. No file names, no commands",
};

/** They look for what is known about the app and its business before they work. */
const looksUp: StageKey[] = [...writes, "tests", "build"];
const mostNotFound = 3;

/** Only these change files, so only these can meet one that is closed. */
const changesFiles: StageKey[] = ["tests", "build"];

export function shape(asked: Wanted): string {
  const file = changesFiles.includes(asked.stage)
    ? `, "file": "only when a file has to change that you may not change: its path and nothing else, and the whole change in the reason"`
    : "";
  const all = [
    ...fields(asked),
    `"done": ["${doneOf[asked.stage] ?? "..."}"]`,
    `"open": ["what is not done or not tested"]`,
    `"needs": ["what the next agent needs to know"]`,
    ...(looksUp.includes(asked.stage) && !asked.second
      ? [
          `"notFound": ["what about this app or its business you looked for, needed and found nowhere, named in at most eight words like the title of a page"] (optional, at most three)`,
        ]
      : []),
  ];
  return [
    "End your last message with one block ```json … ``` of this shape:",
    "```json",
    `{\n  ${all.join(",\n  ")}\n}`,
    "```",
    "That message is your document and your handover. Write no file for them.",
    `If you cannot go on without an answer of a person, the block is {"ask": {"questions": [{"text": "one short question in plain words", "answers": ["two or three answers to choose from"]}], "reason": "why you cannot go on"${file}}}. Ask everything at once, at most five questions. If something stops you for good, it is {"blocked": {"reason": "...", "tried": ["..."]}}.`,
  ].join("\n");
}

class Wrong extends Error {}
type Record_ = Record<string, unknown>;

const object = (value: unknown, at: string): Record_ => {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Wrong(`“${at}” has to be an object.`);
  return value as Record_;
};
/** A person reads it as the name of a file, so a sentence may not stand there. */
const aPath = (value: unknown, at: string): string => {
  const path = text(value, at).trim();
  if (path.length > 300 || /\n|[:;,?!] |\. /.test(path))
    throw new Wrong(
      `“${at}” has to be the path of one file. Leave it out when no closed file has to change.`,
    );
  return path;
};
const text = (value: unknown, at: string): string => {
  if (typeof value !== "string" || !value.trim())
    throw new Wrong(`“${at}” has to be a text.`);
  return value;
};
const boolean = (value: unknown, at: string): boolean => {
  if (typeof value !== "boolean")
    throw new Wrong(`“${at}” has to be true or false.`);
  return value;
};
const number = (value: unknown, at: string): number => {
  if (typeof value !== "number" || !Number.isFinite(value))
    throw new Wrong(`“${at}” has to be a number.`);
  return value;
};
const whole = (value: unknown, at: string): number => {
  if (!Number.isInteger(value) || (value as number) < 1)
    throw new Wrong(`“${at}” has to be a whole number from 1.`);
  return value as number;
};
const oneOf = <T extends string>(
  value: unknown,
  all: readonly T[],
  at: string,
): T => {
  if (!all.includes(value as T))
    throw new Wrong(`“${at}” has to be one of ${all.join(", ")}.`);
  return value as T;
};
const list = <T>(
  value: unknown,
  at: string,
  one: (value: unknown, at: string) => T,
): T[] => {
  if (!Array.isArray(value)) throw new Wrong(`“${at}” has to be a list.`);
  return value.map((each, i) => one(each, `${at}[${i}]`));
};
/** A field that may be left out. */
const maybe = <K extends string, T>(
  from: Record_,
  name: K,
  one: (value: unknown, at: string) => T,
  at = "",
): { [key in K]?: T } =>
  from[name] === undefined || from[name] === null
    ? {}
    : ({ [name]: one(from[name], `${at}${name}`) } as { [key in K]: T });
const texts = (value: unknown, at: string) => list(value, at, text);

const aFinding = (value: unknown, at: string): Finding => {
  const one = object(value, at);
  return {
    text: text(one.text, `${at}.text`),
    blocks: boolean(one.blocks, `${at}.blocks`),
    ...maybe(one, "place", text, `${at}.`),
    ...maybe(one, "howToSee", text, `${at}.`),
  };
};
const aTicket = (value: unknown, at: string): HandedTicket => {
  const one = object(value, at);
  const range = (value: unknown, at: string) => {
    const two = object(value, at);
    return {
      low: number(two.low, `${at}.low`),
      high: number(two.high, `${at}.high`),
    };
  };
  return {
    key: text(one.key, `${at}.key`),
    title: text(one.title, `${at}.title`),
    kind: oneOf(one.kind, kinds, `${at}.kind`),
    points: list(one.points, `${at}.points`, whole),
    screenIds: texts(one.screenIds, `${at}.screenIds`),
    needs: texts(one.needs, `${at}.needs`),
    repositoryIds: texts(one.repositoryIds, `${at}.repositoryIds`),
    size: oneOf(one.size, sizes, `${at}.size`),
    sizeReason: text(one.sizeReason, `${at}.sizeReason`),
    risks: list(one.risks, `${at}.risks`, (v, a) => oneOf(v, risks, a)),
    ...maybe(one, "range", range, `${at}.`),
    ...maybe(
      one,
      "fromPrototype",
      (v, a) => oneOf(v, fromPrototype, a),
      `${at}.`,
    ),
  };
};
const aRow = (value: unknown, at: string): MapRow => {
  const one = object(value, at);
  const id = text(one.id, `${at}.id`);
  if (!/^S[1-9][0-9]*$/.test(id))
    throw new Wrong(`“${at}.id” has to be S with a number, such as S1.`);
  return {
    id,
    name: text(one.name, `${at}.name`),
    change: oneOf(one.change, changes, `${at}.change`),
    why: text(one.why, `${at}.why`),
    ...maybe(one, "of", text, `${at}.`),
    ...maybe(one, "under", text, `${at}.`),
  };
};
const aScreen = (value: unknown, at: string): MenuScreen => {
  const one = object(value, at);
  const id = text(one.id, `${at}.id`);
  if (!/^M[1-9][0-9]*$/.test(id))
    throw new Wrong(`“${at}.id” has to be M with a number, such as M1.`);
  return {
    id,
    name: text(one.name, `${at}.name`),
    ...maybe(one, "under", text, `${at}.`),
  };
};
/** The app checks it again. Here the agent can still correct it. */
function fits(rows: MapRow[], menu: MenuScreen[]) {
  const above = new Map(
    [...menu, ...rows].map((one) => [one.id, one.under] as const),
  );
  if (above.size < menu.length + rows.length)
    throw new Wrong("Each screen needs an id of its own.");
  const changed = new Set<string>();
  for (const { id, change, of } of rows) {
    if (!of) continue;
    if (change === "new") throw new Wrong(`${id} is new, so it has no “of”.`);
    if (!menu.some((one) => one.id === of))
      throw new Wrong(`${id} changes ${of}, which is no screen of today.`);
    if (changed.has(of))
      throw new Wrong(`Two rows change ${of}. Make them one row.`);
    changed.add(of);
    if (above.get(id)) above.set(of, above.get(id));
    above.set(id, of);
  }
  for (const id of above.keys()) {
    const seen = new Set<string>();
    for (let at: string | undefined = id; at; at = above.get(at)) {
      if (!above.has(at))
        throw new Wrong(`A screen stands under ${at}, which does not exist.`);
      if (seen.has(at)) throw new Wrong(`${id} stands under itself.`);
      seen.add(at);
    }
  }
}
const aTask = (value: unknown, at: string): HandedTask => {
  const one = object(value, at);
  const part = text(one.part, `${at}.part`);
  if (!/^[A-Z]{2,4}$/.test(part))
    throw new Wrong(`“${at}.part” has to be 2 to 4 capital letters.`);
  return {
    key: text(one.key, `${at}.key`),
    ...(one.title !== undefined && { title: text(one.title, `${at}.title`) }),
    part,
    repositoryId: text(one.repositoryId, `${at}.repositoryId`),
    files: texts(one.files, `${at}.files`),
    dependsOn: texts(one.dependsOn, `${at}.dependsOn`),
  };
};
const aSearch = (value: unknown, at: string): SearchFor => {
  const one = object(value, at);
  const paths = texts(one.paths, `${at}.paths`);
  if (!paths.length || paths.length > 50)
    throw new Wrong(`“${at}.paths” has to name 1 to 50 files or patterns.`);
  const search = {
    paths,
    ...maybe(one, "contains", text, `${at}.`),
    ...maybe(one, "gone", boolean, `${at}.`),
  };
  if ([...paths, search.contains ?? ""].some((each) => each.length > 500))
    throw new Wrong(`“${at}” is too long.`);
  if (search.gone && !search.contains)
    throw new Wrong(`“${at}.gone” needs “contains”: what is gone afterwards.`);
  return search;
};
const aPlaceSearch = (value: unknown, at: string): PlaceSearch => {
  const one = object(value, at);
  const part = text(one.part, `${at}.part`);
  if (!/^[A-Z]{2,4}$/.test(part))
    throw new Wrong(`“${at}.part” has to be 2 to 4 capital letters.`);
  return {
    repositoryId: text(one.repositoryId, `${at}.repositoryId`),
    part,
    search: aSearch(one.search, `${at}.search`),
    shared: texts(one.shared ?? [], `${at}.shared`),
  };
};
const aScript = (value: unknown, at: string): HandedScript => {
  const one = object(value, at);
  return {
    text: text(one.text, `${at}.text`),
    search: aSearch(one.search, `${at}.search`),
  };
};
const aLeftOut = (value: unknown, at: string): LeftOut => {
  const one = object(value, at);
  return {
    file: text(one.file, `${at}.file`),
    reason: text(one.reason, `${at}.reason`).slice(0, 1000),
  };
};
const aCheck = (value: unknown, at: string): CheckResult => {
  const one = object(value, at);
  const check = text(one.check, `${at}.check`);
  const outcome = oneOf(one.outcome, outcomes, `${at}.outcome`);
  if (outcome === "not_run")
    return { check, outcome, reason: text(one.reason, `${at}.reason`) };
  if (outcome === "passed") return { check, outcome };
  return {
    check,
    outcome,
    failure: {
      check,
      expected: text(one.expected, `${at}.expected`),
      happened: text(one.happened, `${at}.happened`),
      log: typeof one.log === "string" ? one.log.slice(-4000) : "",
      tried: one.tried === undefined ? [] : texts(one.tried, `${at}.tried`),
    },
  };
};
const aTest = (value: unknown, at: string): NewTest => {
  const one = object(value, at);
  return {
    file: text(one.file, `${at}.file`),
    failsWith: text(one.failsWith, `${at}.failsWith`),
    ...maybe(one, "check", text, `${at}.`),
  };
};

/** What was there before is filled in by the app, never by the agent. */
const aRule = (value: unknown, at: string): RuleChange => {
  const one = object(value, at);
  // A file may be emptied.
  if (typeof one.text !== "string")
    throw new Wrong(`“${at}.text” has to be a text.`);
  return {
    path: text(one.path, `${at}.path`),
    text: one.text,
    why: text(one.why, `${at}.why`),
  };
};

/** Only a number of the list counts. With one check, it is that one. */
const proving = ({ check, ...test }: NewTest, checks?: string[]): NewTest => {
  if (!checks) return { ...test, ...(check ? { check } : {}) };
  const found = check ?? (checks.length === 1 ? checks[0] : undefined);
  return found && checks.includes(found) ? { ...test, check: found } : test;
};

function contested(value: unknown, failures: Failure[]): Contested[] {
  const seen = new Set<number>();
  return list(value, "contested", (each, at) => {
    const one = object(each, at);
    const n = whole(one.number, `${at}.number`);
    const point = failures[n - 1];
    if (!point || seen.has(n))
      throw new Wrong(`Point ${n} is not one that came back, or is twice.`);
    if (!mayContest(point))
      throw new Wrong(`Point ${n} has to be repaired. It cannot be contested.`);
    seen.add(n);
    return { number: n, reason: text(one.reason, `${at}.reason`) };
  });
}

/** All questions of a round, or one in plain words. */
function asks(ask: Record_) {
  if (ask.questions === undefined)
    return { question: text(ask.question, "ask.question") };
  const questions = list(ask.questions, "ask.questions", (value, at) => {
    const one = object(value, at);
    return {
      text: text(one.text, `${at}.text`),
      answers: texts(one.answers ?? [], `${at}.answers`),
    };
  });
  if (!questions.length || questions.length > 5)
    throw new Wrong("“ask.questions” has to have one to five questions.");
  for (const { text: words, answers } of questions)
    if (
      words.length > 500 ||
      answers.length > 4 ||
      answers.some((a) => a.length > 200)
    )
      throw new Wrong(
        "Each question is at most 500 characters long, with at most four short answers to choose from.",
      );
  return { question: questions.map((one) => one.text).join(" "), questions };
}

function build(given: Record_, asked: Wanted): Result {
  const { stage, second, own } = asked;
  if (given.ask !== undefined) {
    const ask = object(given.ask, "ask");
    const file = changesFiles.includes(stage)
      ? maybe(ask, "file", aPath, "ask.").file
      : undefined;
    return {
      kind: "ask",
      ...asks(ask),
      reason: text(ask.reason, "ask.reason"),
      ...(file ? { access: { kind: "file", what: file } } : {}),
    };
  }
  if (given.blocked !== undefined) {
    const blocked = object(given.blocked, "blocked");
    return {
      kind: "blocked",
      reason: text(blocked.reason, "blocked.reason"),
      tried: texts(blocked.tried, "blocked.tried"),
    };
  }
  const handover = {
    done: texts(given.done, "done"),
    open: texts(given.open, "open"),
    needs: texts(given.needs, "needs"),
  };
  const result: Extract<Result, { kind: "done" }> = {
    kind: "done",
    documents: [],
    handover,
    checks: [],
  };
  // It only helps people, so a wrong form of it never sends the work back.
  const notFound = (Array.isArray(given.notFound) ? given.notFound : [])
    .filter((one) => typeof one === "string" && one.trim())
    .slice(0, mostNotFound);
  if (notFound.length && !second && looksUp.includes(stage))
    result.notFound = notFound;
  const reviews = second || stage === "review";
  if (reviews || own)
    result.findings = list(given.findings, "findings", aFinding);

  const type = second ? "findings" : documents[stage];
  if (type) {
    const facts = maybe(given, "facts", (value, at) =>
      list(value, at, (each, where) => {
        const fact = object(each, where);
        return {
          text: text(fact.text, `${where}.text`),
          trust: oneOf(fact.trust, trusts, `${where}.trust`),
          ...maybe(fact, "source", text, `${where}.`),
        };
      }),
    ).facts;
    const summary = () =>
      [
        ...(result.findings ?? []).map(
          (f) => `${f.blocks ? "Blocks: " : ""}${f.text}`,
        ),
        ...handover.done,
      ]
        .map((line) => `- ${line}`)
        .join("\n");
    const document: HandedDocument = {
      type,
      content:
        !second && !own && writes.includes(stage)
          ? asked.draft
            ? joined(asked.draft, maybe(given, "content", text).content ?? "")
            : text(given.content, "content")
          : (maybe(given, "content", text).content ?? summary()),
      facts: !second && writes.includes(stage) ? (facts ?? []) : [],
    };
    // Finished sections of an earlier try stay as they are.
    const words = document.content.trim().split(/\s+/).length;
    const read = type === "brief" || type === "requirements";
    // People jump from section to section, and follow the one being written.
    if (read && !own && !asked.draft && words > 150) {
      const headings = document.content.match(/^#{1,6} +\S/gm) ?? [];
      if (headings.length < 3)
        throw new Wrong(
          "“content” has no headings. Put each part under a line of its own that begins with “## ”.",
        );
    }
    if (type === "brief" && !own && !asked.draft) {
      if (words > mostInABrief)
        throw new Wrong(
          `The brief has ${words} words, and a person reads one page. Shorten “content” to 500 words: leave out points, checks and details of screens, and keep every open question.`,
        );
    }
    if (!second && stage === "prd")
      document.points = list(given.points, "points", (each, at) => {
        const point = object(each, at);
        return {
          number: whole(point.number, `${at}.number`),
          text: text(point.text, `${at}.text`),
        };
      });
    if (!second && stage === "map") {
      document.screens = list(given.screens, "screens", aRow);
      if (!document.screens.length)
        throw new Wrong("“screens” has to name every screen of the map.");
      if (!asked.confirms.menu)
        document.menu = list(given.menu, "menu", aScreen);
      fits(document.screens, asked.confirms.menu ?? document.menu ?? []);
    }
    result.documents.push(document);
  }
  if (second) return result;

  if (stage === "prd")
    Object.assign(result, maybe(given, "screensChange", boolean));
  if (stage === "slicing") {
    result.tickets = list(given.tickets, "tickets", aTicket);
    if (asked.confirms.promotes)
      for (const [i, one] of result.tickets.entries())
        if (!one.fromPrototype || !one.range)
          throw new Wrong(
            `“tickets[${i}]” needs “fromPrototype” (${fromPrototype.join(", ")}) and “range”.`,
          );
  }
  if (stage === "plan") {
    if ((given.tasks === undefined) === (given.batch === undefined))
      throw new Wrong("Hand in “tasks” or “batch”, one of the two.");
    if (given.batch === undefined)
      result.tasks = list(given.tasks, "tasks", aTask);
    else result.batch = list(given.batch, "batch", aPlaceSearch);
    if (asked.confirms.agents)
      Object.assign(result, maybe(given, "agents", texts));
    if (result.batch && !result.batch.length)
      throw new Wrong("“batch” names one search for each repository.");
  }
  if (stage === "tests" || stage === "build")
    Object.assign(
      result,
      maybe(given, "newTests", (value, at) =>
        list(value, at, aTest).map((one) =>
          proving(one, asked.confirms.checks),
        ),
      ),
    );
  if (stage === "build") {
    if (asked.confirms.script === "first" && given.script === undefined)
      throw new Wrong(
        "This change is made by a script. Hand it in as “script”, with its search.",
      );
    if (asked.confirms.script)
      Object.assign(result, maybe(given, "script", aScript));
    if (asked.confirms.script || asked.confirms.places)
      Object.assign(
        result,
        maybe(given, "leftOut", (value, at) => list(value, at, aLeftOut)),
      );
    Object.assign(
      result,
      maybe(given, "noTest", text),
      maybe(given, "looksTheSame", text),
    );
    if (result.noTest && result.newTests?.length)
      throw new Wrong("Hand in “newTests” or “noTest”, not both.");
    if (asked.proposes)
      Object.assign(
        result,
        maybe(given, "ruleChanges", (value, at) => list(value, at, aRule)),
      );
    if (given.contested !== undefined)
      result.contested = contested(given.contested, asked.failures);
  }
  if (stage === "build" || stage === "review")
    Object.assign(
      result,
      maybe(given, "risks", (value, at) =>
        list(value, at, (each, where) => oneOf(each, risks, where)),
      ),
    );
  if (stage === "review" && asked.confirms.noTest)
    result.noTestConfirmed = boolean(given.noTestConfirmed, "noTestConfirmed");
  if (stage === "review" && asked.confirms.looksTheSame)
    result.looksTheSameConfirmed = boolean(
      given.looksTheSameConfirmed,
      "looksTheSameConfirmed",
    );
  if (stage === "review" && asked.confirms.asked?.length) {
    result.checks = list(given.checks, "checks", aCheck);
    const said = result.checks.map((one) => one.check).sort();
    if (said.join() !== [...asked.confirms.asked].sort().join())
      throw new Wrong(
        `“checks” has to name each of these once, and nothing else: ${asked.confirms.asked.join(", ")}.`,
      );
  }
  if (stage === "testing") result.checks = list(given.checks, "checks", aCheck);
  return result;
}

/** The result in the last block of JSON of a message, or what is wrong. */
export function parse(
  message: string,
  asked: Wanted,
): { result: Result } | { problem: string } {
  // A text inside JSON holds no line break, so no fence inside it starts a line.
  const starts = [...message.matchAll(/^[ \t]*```json[ \t]*$/gm)];
  const start = starts.at(-1);
  if (!start) return { problem: "There is no block ```json … ```." };
  const rest = message.slice(start.index + start[0].length);
  const end = /^[ \t]*```[ \t]*$/m.exec(rest);
  if (!end) return { problem: "The block ```json is not closed." };
  let given: unknown;
  try {
    given = JSON.parse(rest.slice(0, end.index));
  } catch (error) {
    return { problem: `The block is not JSON: ${(error as Error).message}` };
  }
  try {
    return {
      result: coverAll(build(object(given, "the block"), asked)),
    };
  } catch (error) {
    if (!(error instanceof Wrong)) throw error;
    return { problem: error.message };
  }
}

/** The text of the last turn. */
function lastTurn(steps: Step[]) {
  const ends = steps.flatMap((s, i) => (s.type === "end" ? [i] : []));
  if (ends.at(-1) === steps.length - 1) ends.pop();
  return steps
    .slice((ends.at(-1) ?? -1) + 1)
    .flatMap((s) => (s.type === "text" ? [s.text] : []))
    .join("\n");
}

/** What the agent of a stage draws, when it does. */
export const drawingFor = ({ stage, second, own, confirms }: Wanted) =>
  stage === "screens" && !second && !own ? confirms.drawing : undefined;

/** What an agent is told when its answer cannot be used. */
export const again = (problem: string) =>
  `The app could not take your answer: ${problem}\nSend the block again, whole and corrected. Change nothing else.`;

/**
 * Reads the result of an agent that is ready. A wrong answer is told once in the
 * same chat.
 */
export async function read(
  given: JobDelivery,
  run: Run,
  place: Pick<Place, "folder">,
  brief: { confirms?: Confirms; draft?: string; judge?: Judge },
): Promise<Result> {
  const asked = wanted(
    given.job,
    given.stageRun.stage,
    brief.confirms,
    brief.draft,
  );
  const drawing = drawingFor(asked);
  const take = async (said: string, last = false) => {
    const found = parse(said, asked);
    if (!("problem" in found) && brief.judge)
      return brief.judge(found.result, last);
    if (!drawing || "problem" in found || found.result.kind !== "done")
      return found;
    const files = await collect(place.folder, drawing, true);
    if ("wrong" in files)
      return { problem: `The files cannot be taken yet. ${files.wrong}` };
    return { result: { ...found.result, drawn: files.drawn } };
  };
  let steps = await run.steps();
  let found = await take(lastTurn(steps));
  if ("problem" in found) {
    const before = steps.length;
    await run.send(again(found.problem));
    const ended = await run.finished;
    if (ended.outcome !== "done")
      throw new Error(ended.reason ?? "The agent ended without a result.");
    steps = await run.steps();
    found = await take(lastTurn(steps.slice(before)), true);
    if ("problem" in found)
      throw new Error(
        `The agent did not hand in a result that can be used: ${found.problem}`,
      );
  }
  return found.result;
}
