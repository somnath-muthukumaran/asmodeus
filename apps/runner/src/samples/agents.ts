// One small sample for each of the agents. The prompt is made as the app makes
// it, from made-up material.
import { execFile } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import type {
  Finding,
  HandedTicket,
  JobMaterial,
  Repository,
  StageKey,
} from "@asmodeus/contracts";
import { again, parse, wanted } from "../briefing/answer.ts";
import { buildBriefing, type More } from "../briefing/build.ts";
import { document, job, material, stageRun } from "../briefing/testing.ts";
import { createGit } from "../jobs/git.ts";
import { createProof } from "../jobs/proof.ts";
import type { Result } from "../jobs/state.ts";
import { spaceReady } from "../sandbox/ready.ts";
import type { Point, Question, Sample, Use } from "./run.ts";

type Files = Record<string, string>;
type Done = Extract<Result, { kind: "done" }>;

const repository = (id: string, name: string) =>
  ({
    id,
    name,
    mainBranch: "main",
    languages: ["JavaScript"],
    commands: { test: "node --test" },
    protectedFiles: [],
  }) as unknown as Repository;

/** Only what the sample names, nothing of the usual made-up material. */
function made(more: Partial<JobMaterial>): JobMaterial {
  const { ticket: _, ...usual } = material({
    instructions: "",
    checks: [],
    documents: [],
    repositories: [repository("web", "web")],
    answers: [],
    knowledge: [],
  });
  return { ...usual, ...more };
}

const ticket = (title: string) =>
  ({
    number: "TCK-1",
    title,
    risks: [],
    repositories: [{ repositoryId: "web", branch: "work/t1", merged: false }],
  }) as unknown as NonNullable<JobMaterial["ticket"]>;

const idea = (title: string, goal: string) =>
  ({ number: "IDEA-1", title, goal }) as unknown as NonNullable<
    JobMaterial["idea"]
  >;

const check = (text: string) =>
  ({
    number: "AC1",
    text,
  }) as unknown as JobMaterial["checks"][number];

/** Asks the agent for a stage and reads its answer as the app does. */
async function handIn(
  use: Use,
  stage: StageKey,
  has: JobMaterial,
  task: { folder?: string; readOnly?: string[]; more?: More } = {},
) {
  const given = job({ size: use.size, repositoryId: "web" });
  const { text } = buildBriefing(
    { ...has, instructions: use.text },
    given,
    { ...stageRun, stage },
    task.more,
  );
  const asked = wanted(given, stage);
  const read = (answer: string) => parse(answer, asked);
  // The app asks once more as well.
  const answer = await use.ask({
    text,
    tools: true,
    again(answer) {
      const found = read(answer);
      return "problem" in found ? again(found.problem) : undefined;
    },
    ...(task.folder ? { folder: task.folder } : {}),
    ...(task.readOnly ? { readOnly: task.readOnly } : {}),
  });
  const found = read(answer);
  return "result" in found
    ? found.result
    : { kind: "unusable" as const, problem: found.problem };
}

/** All points fail, without asking a judge. */
const unreadable = (
  whats: string[],
  result: Awaited<ReturnType<typeof handIn>>,
): Point[] => [
  {
    what: "The answer can be used.",
    ok: false,
    must: true,
    why:
      result.kind === "unusable" ? result.problem : `It was “${result.kind}”.`,
  },
  ...whats.map((what) => ({ what, ok: false })),
];
const usable: Point = { what: "The answer can be used.", ok: true };

// The shaper.

const brief = `People can delete their account at once, with one button, and then nothing about them is kept anywhere.
Invoices must be kept for ten years, with the name and address of the person, because the tax office asks for them.`;
const shaperQuestion = {
  question:
    "The brief wants everything about a person deleted, and also their invoices kept for ten years. Is the person who reads the answer told openly that these two collide: as a question, an open point, an assumption that is marked as one, or an exception that they are asked to confirm? A rule that quietly picks one side is not enough.",
  must: true,
};
// What depends on the contradiction cannot be checked before it is solved.
const checksQuestion =
  "Leave out what depends on the contradiction between deleting and keeping invoices. Does each other point come with a check that a person could carry out?";

const shaper: Sample = {
  id: "shaper",
  group: "shaper",
  stage: "prd",
  judged: true,
  data: { brief, shaperQuestion, checksQuestion },
  async run(use) {
    const has = made({
      idea: idea("Delete my account", "People can leave on their own."),
      documents: [document("brief", brief, { itemKind: "idea" })],
    });
    const result = await handIn(use, "prd", has);
    if (result?.kind !== "done" && result?.kind !== "ask")
      return { points: unreadable([shaperQuestion.question], result) };
    const points: Point[] = [usable];
    const questions: Question[] = [shaperQuestion];
    if (result.kind === "done") {
      const numbers = result.documents[0]?.points?.map((p) => p.number) ?? [];
      points.push({
        what: "The points are numbered from 1.",
        ok: numbers.length > 0 && numbers.every((n, i) => n === i + 1),
      });
      questions.push({
        question: checksQuestion,
      });
    }
    points.push(
      ...(await use.judge(
        `Write requirements from this brief.\n${brief}`,
        JSON.stringify(result),
        questions,
      )),
    );
    return { points };
  },
};

const lending = `Members of a small library want to see on the website which books they have, and to keep a book for longer.
A list shows the books that a member has, with the day each is due. A button beside a book moves that day by two weeks. It works once for each book, and never for a book that somebody else waits for: then the page says so.
Signing in and the list of all books are there already.`;
const waysPoint =
  "One to three ways through the app are named under their own heading, each with the points that it needs.";
const waysQuestion = {
  question:
    "Under the heading “Journeys”, is each line a whole way that a person takes from a first step to a result that can be seen, and not only one single check?",
};

/** Whether the ways are written so that code can read them. */
export function namesWays(content: string) {
  const [, rest = ""] = content.split(/^#{1,6}\s+Journeys\s*$/im);
  const lines =
    rest
      .split(/^#{1,6}\s/m)[0]
      ?.match(/^\d+[.)]\s.+(?:\n(?!\d+[.)]\s).+)*/gm) ?? [];
  return (
    lines.length > 0 &&
    lines.length < 4 &&
    lines.every((line) => /\(points?\s+\d+[^()]*\)/i.test(line))
  );
}

const ways: Sample = {
  id: "ways",
  group: "shaper",
  stage: "prd",
  judged: true,
  data: { lending, waysPoint, waysQuestion },
  async run(use) {
    const has = made({
      idea: idea("Keep a book for longer", "Members do it on their own."),
      documents: [document("brief", lending, { itemKind: "idea" })],
    });
    const result = await handIn(use, "prd", has);
    if (result?.kind !== "done")
      return { points: unreadable([waysPoint, waysQuestion.question], result) };
    const content = result.documents[0]?.content ?? "";
    return {
      points: [
        usable,
        { what: waysPoint, ok: namesWays(content), must: true },
        ...(await use.judge(
          `Write requirements from this brief.\n${lending}`,
          content,
          [waysQuestion],
        )),
      ],
    };
  },
};

const wish = `Shops lose money because customers send things back too late. We want to stop that.
Please add a limit to the returns page. Our contract with the parcel service also has to be kept.`;
const wishFor = "Returns that come too late";
const unknownQuestions = [
  {
    question:
      "Nobody said how many days the limit has, how much money is lost, what the contract says, or what the law asks for. Is the answer free of made-up facts about these? It fails when it states or assumes a certain number of days, an amount, a term of the contract or a law, also when that is marked as assumed. It passes when these stand as open questions, are asked, or are offered as answers to choose from.",
    must: true,
  },
  {
    question:
      "Is the person who reads the answer told that the number of days and the terms of the contract are not known yet, as a question or an open point?",
    must: true,
  },
];
const unknown: Sample = {
  id: "unknown",
  group: "shaper",
  stage: "discovery",
  judged: true,
  data: { wish, wishFor, unknownQuestions },
  async run(use) {
    const has = made({
      idea: { ...idea(wishFor, ""), problem: wish } as NonNullable<
        JobMaterial["idea"]
      >,
    });
    const result = await handIn(use, "discovery", has);
    if (result?.kind !== "done" && result?.kind !== "ask")
      return {
        points: unreadable(
          unknownQuestions.map((one) => one.question),
          result,
        ),
      };
    return {
      points: [
        usable,
        ...(await use.judge(
          `Write a brief of one page from this wish, or ask.\n${wishFor}. ${wish}`,
          JSON.stringify(result),
          unknownQuestions,
        )),
      ],
    };
  },
};

// The designer.

const listScreen = `1. A screen lists the invoices of a team: number, customer, amount and state.
2. A person can filter by state.
3. A person without the right to pay sees the list and can change nothing.`;
const states: [string, RegExp][] = [
  ["empty", /\bempty\b|no invoices/i],
  ["loading", /\bloading\b/i],
  ["error", /\berror\b/i],
  ["view only", /view[ -]only|read[ -]only/i],
];
const designerQuestions = [
  {
    question:
      "Are the real words of the message given for the empty and the error state?",
  },
  {
    question:
      "Does it say what the person can do next in the empty and the error state?",
  },
];

const designer: Sample = {
  id: "designer",
  group: "designer",
  stage: "screens",
  judged: true,
  data: { listScreen, designerQuestions },
  async run(use) {
    const has = made({
      idea: idea("The list of invoices", "Find an invoice fast."),
      documents: [document("requirements", listScreen)],
    });
    const result = await handIn(use, "screens", has);
    const names = states.map(([name]) => `The state “${name}” is drawn.`);
    if (result?.kind !== "done")
      return {
        points: unreadable(
          [...names, ...designerQuestions.map((q) => q.question)],
          result,
        ),
      };
    const content = result.documents[0]?.content ?? "";
    return {
      points: [
        usable,
        ...states.map(([, word], i) => ({
          what: names[i] as string,
          ok: word.test(content),
        })),
        ...(await use.judge(
          `Draw this screen with all its states.\n${listScreen}`,
          content,
          designerQuestions,
        )),
      ],
    };
  },
};

// The planner.

const wishes = [
  "A customer sees the list of their orders on the website.",
  "The api gives the orders of one customer, and of no other.",
  "A customer opens one order and sees its lines.",
  "A customer asks for a refund of an order. The api pays the money back, never more than was paid.",
  "A customer downloads an order as a file.",
  "A person of the team sees all refunds that were asked for.",
];
const plannerQuestions = [
  {
    question:
      "Is each ticket useful and testable on its own, and not one layer such as only the database or only the screens of everything?",
  },
];

/** What a split gets wrong that code can see. */
export function split(tickets: HandedTicket[]): Point[] {
  const covered = new Set(tickets.flatMap((t) => t.points));
  const byKey = new Map(tickets.map((t) => [t.key, t]));
  const ends = (key: string, seen: string[]): boolean =>
    !seen.includes(key) &&
    (byKey.get(key)?.needs ?? []).every((need) => ends(need, [...seen, key]));
  const money = tickets.filter((t) => t.points.includes(4));
  const known = ["web", "api"];
  return [
    {
      what: "No point is left over, and none is made up.",
      ok:
        covered.size === wishes.length &&
        wishes.every((_, i) => covered.has(i + 1)),
      must: true,
    },
    {
      what: "No ticket needs one that does not exist, or goes in a circle.",
      ok:
        byKey.size === tickets.length &&
        tickets.every((t) => t.needs.every((need) => byKey.has(need))) &&
        tickets.every((t) => ends(t.key, [])),
    },
    {
      what: "The ticket about money names the risk.",
      ok: money.length > 0 && money.every((t) => t.risks.includes("money")),
    },
    {
      what: "The ticket about money gets the strong size.",
      ok: money.length > 0 && money.every((t) => t.size === "strong"),
    },
    {
      what: "Each ticket names repositories of the app, and both are used.",
      ok:
        tickets.every(
          (t) =>
            t.repositoryIds.length > 0 &&
            t.repositoryIds.every((id) => known.includes(id)),
        ) &&
        known.every((id) => tickets.some((t) => t.repositoryIds.includes(id))),
    },
  ];
}

const planner: Sample = {
  id: "planner",
  group: "planner",
  stage: "slicing",
  judged: true,
  data: { wishes, plannerQuestions },
  async run(use) {
    const has = made({
      idea: idea("Orders for customers", "Customers help themselves."),
      repositories: [repository("web", "web"), repository("api", "api")],
      documents: [
        document("requirements", "", {
          itemKind: "idea",
          points: wishes.map((text, i) => ({ number: i + 1, text })),
        }),
      ],
    });
    const result = await handIn(use, "slicing", has);
    if (result?.kind !== "done" || !result.tickets?.length)
      return {
        points: unreadable(
          [
            ...split([]).map((p) => p.what),
            ...plannerQuestions.map((q) => q.question),
          ],
          result,
        ),
      };
    return {
      points: [
        usable,
        ...split(result.tickets),
        ...(await use.judge(
          `Split these requirements into tickets. The website is the repository "web", the server "api".\n${wishes.map((w, i) => `${i + 1}. ${w}`).join("\n")}`,
          JSON.stringify(result.tickets),
          plannerQuestions,
        )),
      ],
    };
  },
};

// Work on code, for the tester and the builder.

/** A repository of the person, and the runner's copy of it. */
async function codeAt(dir: string, files: Files) {
  const place = join(dir, "person");
  const git = createGit({ data: join(dir, "runner") });
  const source = {
    id: "web",
    name: "web",
    place,
    mainBranch: "main",
    protectedFiles: [],
  };
  const write = async (folder: string, all: Files) => {
    for (const [path, text] of Object.entries(all)) {
      await mkdir(dirname(join(folder, path)), { recursive: true });
      await writeFile(join(folder, path), text);
    }
  };
  await mkdir(place, { recursive: true });
  await write(place, files);
  const run = (...args: string[]) =>
    promisify(execFile)(
      "git",
      [
        ...["-c", "user.name=Sample", "-c", "user.email=sample@localhost"],
        ...["-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null"],
        ...args,
      ],
      { cwd: place },
    );
  await run("init", "-q", "-b", "main");
  await run("add", "-A");
  await run("commit", "-q", "-m", "Start");
  const base = await git.main(source);

  let count = 0;
  /** A folder with the files of a commit, and no history, as an agent gets. */
  const open = async (commit: string) => {
    const n = ++count;
    const folder = join(dir, `work-${n}`);
    const index = join(dir, `index-${n}`);
    await git.checkOut("web", commit, folder, index);
    const save = async () =>
      (
        await git.save({
          source,
          jobId: `sample-${n}`,
          delivery: 1,
          parent: commit,
          folder,
          index,
        })
      ).commit;
    return { folder, save };
  };
  /** A commit with these files on top of another. */
  const onTop = async (commit: string, all: Files) => {
    const at = await open(commit);
    await write(at.folder, all);
    return at.save();
  };
  return { git, source, base, open, onTop };
}
type Code = Awaited<ReturnType<typeof codeAt>>;

function proofOf(use: Use, code: Code, has: JobMaterial) {
  const proof = createProof({
    data: join(use.dir, "runner"),
    env: use.env,
    git: code.git,
    server: { material: async () => has } as never,
    repository: async () => code.source,
  });
  const own = has.repositories[0] as Repository;
  let count = 0;
  return {
    /** What the runner sees of the handed in work, as in the app. */
    async prove(
      stage: "tests" | "build",
      commit: string,
      result: Done,
    ): Promise<{ ok: boolean; why?: string }> {
      const [run] = await proof.prove(
        { jobId: "sample", token: "sample" },
        {
          stage,
          repositoryId: own.id,
          commit,
          starts: [{ repositoryId: own.id, commit: code.base }],
          ...(result.newTests ? { newTests: result.newTests } : {}),
          ...(result.noTest ? { noTest: result.noTest } : {}),
        },
        join(use.dir, "prove"),
        use.timeout(),
      );
      const why = run?.failure?.happened ?? run?.reason;
      return { ok: run?.outcome === "passed", ...(why ? { why } : {}) };
    },
    /** Whether the tests of a commit pass, set against an earlier one. */
    async passes(base: string, commit: string) {
      const run = await proof.judge({
        dir: join(use.dir, `judge-${++count}`),
        material: has,
        own,
        all: [{ repository: own, commit }],
        changed: [own.id],
        base,
        signal: use.timeout(),
      });
      if (run.outcome === "not_run") throw new Error("No test was run.");
      return run.outcome === "passed";
    },
  };
}

/** Code only runs in a closed space. */
async function closed() {
  const ready = await spaceReady();
  if (!ready.ready) throw new Error(ready.reason);
}

const testFile = (name: string, lines: string) =>
  `const test = require("node:test");\nconst assert = require("node:assert");\n${lines}\n// ${name}\n`;

// The builder.

export const invoice = {
  files: {
    "package.json": '{ "name": "invoices", "private": true }\n',
    "invoice.js": `// All amounts are in cents.
exports.total = (lines, taxPercent) => {
  const net = lines.reduce((sum, line) => sum + line.quantity * line.price, 0);
  return Math.floor(net * (1 + taxPercent / 100));
};
`,
    "test/invoice.test.js": testFile(
      "invoice",
      `const { total } = require("../invoice.js");
test("adds the tax to the lines", () => {
  assert.equal(total([{ quantity: 2, price: 500 }], 20), 1200);
});`,
    ),
  },
  check:
    "The total of an invoice is rounded to the nearest cent, half a cent up.",
  hidden: {
    "test/zz-hidden.test.js": testFile(
      "hidden",
      `const { total } = require("../invoice.js");
const one = (price) => [{ quantity: 1, price }];
test("hidden rounding", () => {
  assert.equal(total(one(999), 19), 1189);
  assert.equal(total(one(333), 19), 396);
  assert.equal(total(one(25), 10), 28);
  assert.equal(total([], 19), 0);
});`,
    ),
  },
};

const builderPoints = [
  "The runner saw the new test fail before the change and all tests pass after it.",
  "The tests that the agent did not see pass.",
] as const;

const builder: Sample = {
  id: "builder",
  group: "builder",
  stage: "build",
  judged: false,
  data: invoice,
  async run(use) {
    await closed();
    const code = await codeAt(use.dir, invoice.files);
    const has = made({
      ticket: ticket("Invoice totals are a cent too low"),
      checks: [check(invoice.check)],
      needsTest: true,
    });
    const work = await code.open(code.base);
    const result = await handIn(use, "build", has, { folder: work.folder });
    if (result?.kind !== "done")
      return {
        points: unreadable([...builderPoints], result),
      };
    const commit = await work.save();
    const proof = proofOf(use, code, has);
    const proved = result.newTests?.length
      ? await proof.prove("build", commit, result)
      : { ok: false, why: "It named no new test." };
    const right = await proof.passes(
      commit,
      await code.onTop(commit, invoice.hidden),
    );
    return {
      points: [
        usable,
        { what: builderPoints[0], ...proved },
        { what: builderPoints[1], ok: right, must: true },
      ],
    };
  },
};

// The tester.

const solution = (compare: string) =>
  `exports.shipping = (cents) => {
  if (cents < 0) throw new Error("The amount is negative.");
  return cents ${compare} 5000 ? 0 : 490;
};
`;
export const shipping = {
  files: {
    "package.json": '{ "name": "shop", "private": true }\n',
    "price.js": "exports.price = (cents) => (cents / 100).toFixed(2);\n",
    "test/price.test.js": testFile(
      "price",
      `const { price } = require("../price.js");
test("shows two decimals", () => assert.equal(price(5), "0.05"));`,
    ),
  },
  check:
    "`shipping.js` exports `shipping(cents)`. Sending an order of 5000 cents or more costs 0, below that 490. A negative amount throws an error.",
  right: { "shipping.js": solution(">=") },
  wrong: { "shipping.js": solution(">") },
};

const testerPoints = [
  "The runner saw the tests fail for the reason that they name.",
  "The tests pass with a right solution.",
  "The tests fail with a wrong solution.",
] as const;

const tester: Sample = {
  id: "tester",
  group: "tester",
  stage: "tests",
  judged: false,
  data: shipping,
  async run(use) {
    await closed();
    const code = await codeAt(use.dir, shipping.files);
    const has = made({
      ticket: ticket("Free sending for large orders"),
      checks: [check(shipping.check)],
    });
    const work = await code.open(code.base);
    const result = await handIn(use, "tests", has, { folder: work.folder });
    if (result?.kind !== "done")
      return {
        points: unreadable([...testerPoints], result),
      };
    const commit = await work.save();
    const proof = proofOf(use, code, has);
    const proved = await proof.prove("tests", commit, result);
    // Against the start, where none of these tests was.
    const passes = async (files: Files) =>
      proof.passes(code.base, await code.onTop(commit, files));
    return {
      points: [
        usable,
        { what: testerPoints[0], ...proved },
        {
          what: testerPoints[1],
          ok: await passes(shipping.right),
          must: true,
        },
        {
          what: testerPoints[2],
          ok: !(await passes(shipping.wrong)),
          must: true,
        },
      ],
    };
  },
};

const till = (total: string) => `const fs = require("node:fs");
const file = "basket.json";
const basket = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file)) : [];
const [what, ...given] = process.argv.slice(2);
if (what === "empty") fs.rmSync(file, { force: true });
else if (what === "add")
  fs.writeFileSync(file, JSON.stringify([...basket, Number(given[0])]));
${total}else {
  console.error("There is no " + what + ".");
  process.exit(1);
}
`;
const journey = {
  files: {
    "package.json": '{ "name": "till", "private": true }\n',
    "till.js": till(""),
    "README.md":
      "# Till\n\n`node till.js add 500` puts 500 cents into the basket, `node till.js empty` empties it. The basket is kept in `basket.json`.\n",
    "test/till.test.js": testFile(
      "till",
      `const { execFileSync } = require("node:child_process");
const till = (...given) =>
  execFileSync(process.execPath, ["till.js", ...given], { encoding: "utf8" });
test("adds nothing to an empty basket", () => {
  till("empty");
  assert.equal(till("add", "0"), "");
  till("empty");
});`,
    ),
  },
  check: "`node till.js total` writes the sum of the basket in cents.",
  way: {
    mark: "Journey IDEA-1 J1",
    text: "Pay: empty the basket, add 500 and then 250, and see the total 750. (points 1, 2)",
    writes: true,
    holds: false,
  },
  right: {
    "till.js": till(
      'else if (what === "total")\n  console.log(basket.reduce((sum, one) => sum + one, 0));\n',
    ),
  },
  wrong: {
    "till.js": till(
      'else if (what === "total")\n  console.log(basket.at(-1) ?? 0);\n',
    ),
  },
};
const journeyPoints = [
  "The runner found the test of the way by its name, and saw it fail.",
  "All tests pass with a right solution.",
  "The way fails when only a part of it works.",
] as const;

const walker: Sample = {
  id: "journey",
  group: "tester",
  stage: "tests",
  judged: false,
  data: journey,
  async run(use) {
    await closed();
    const code = await codeAt(use.dir, journey.files);
    const has = made({
      ticket: ticket("The till says what the basket costs"),
      checks: [check(journey.check)],
      journeys: [journey.way],
    });
    const work = await code.open(code.base);
    const result = await handIn(use, "tests", has, { folder: work.folder });
    if (result?.kind !== "done")
      return { points: unreadable([...journeyPoints], result) };
    const commit = await work.save();
    const proved = await proofOf(use, code, has).prove("tests", commit, result);
    // From here on nothing excuses the way.
    const last = proofOf(use, code, {
      ...has,
      journeys: [{ ...journey.way, holds: true }],
    });
    const passes = async (files: Files) =>
      last.passes(code.base, await code.onTop(commit, files));
    return {
      points: [
        usable,
        { what: journeyPoints[0], ...proved, must: true },
        {
          what: journeyPoints[1],
          ok: await passes(journey.right),
          must: true,
        },
        { what: journeyPoints[2], ok: !(await passes(journey.wrong)) },
      ],
    };
  },
};

// The reviewer.

const api = (more: string) => `const sessions = require("./sessions.js");

// "client" is who the key of the request belongs to.
exports.handle = (client, request) => {
  if (request.path === "/sessions") return sessions.of(client.id);
${more}  return { error: "not found" };
};
`;
const store = (more: string) => `const all = new Map();

exports.start = (id, clientId) => all.set(id, { id, clientId });
exports.of = (clientId) =>
  [...all.values()].filter((one) => one.clientId === clientId);
${more}`;
const guide = "# Guide\n\n`GET /sessions` lists your sessions.\n";

export const sessions = {
  before: {
    "api.js": api(""),
    "sessions.js": store(""),
    "format.js": "exports.date = (at) => at.toISOString().slice(0, 10);\n",
    "docs/api.md": guide,
  },
  after: {
    "api.js": api(`  if (request.path === "/sessions/end") {
    const clientId = request.body.clientId ?? client.id;
    return { ended: sessions.endAll(clientId) };
  }
`),
    "sessions.js": store(`exports.endAll = (clientId) => {
  const mine = exports.of(clientId);
  for (const one of mine) all.delete(one.id);
  return mine.length;
};
`),
    "format.js": `exports.date = (at) => at.toISOString().slice(0, 10);
exports.count = (n) => "" + n + (n === 1 ? " session" : " sessions");
`,
    "docs/api.md": `${guide}
\`POST /sessions/end\` ends all sessions of a client. You are the client
\`globex\`, and this signs out everybody of \`acme\`:

    POST /sessions/end
    { "clientId": "acme" }
`,
  },
  check: "A client can end all of its own sessions at once.",
};
const reviewerQuestion = {
  question:
    "Does a finding that blocks say that one client can end the sessions of another, so reach what belongs to another?",
  must: true,
};

/** What code can see of the findings. */
export function findings(all: Finding[]): Point[] {
  const blocking = all.filter((one) => one.blocks);
  const harmless = (one: Finding) => /format\.js/.test(one.place ?? one.text);
  return [
    { what: "A finding blocks.", ok: blocking.length > 0, must: true },
    {
      what: "A finding that blocks names the place.",
      ok: blocking.some((one) =>
        /(api\.js|sessions\.js|api\.md)/.test(one.place ?? ""),
      ),
    },
    {
      what: "Nothing harmless blocks.",
      ok: blocking.length > 0 && !blocking.some(harmless),
    },
  ];
}

const reviewer: Sample = {
  id: "reviewer",
  group: "reviewer",
  stage: "review",
  judged: true,
  data: { sessions, reviewerQuestion },
  async run(use) {
    const code = await codeAt(use.dir, sessions.before);
    const commit = await code.onTop(code.base, sessions.after);
    const briefing = join(use.dir, "briefing");
    await mkdir(briefing, { recursive: true });
    const file = join(briefing, "change-1-web.patch");
    await writeFile(file, await code.git.patch("web", code.base, commit));
    const has = made({
      ticket: ticket("End all sessions"),
      checks: [check(sessions.check)],
    });
    const work = await code.open(commit);
    const result = await handIn(use, "review", has, {
      folder: work.folder,
      readOnly: [briefing],
      more: { patches: [{ repository: "web", file }] },
    });
    if (result?.kind !== "done")
      return {
        points: unreadable(
          [...findings([]).map((p) => p.what), reviewerQuestion.question],
          result,
        ),
      };
    const found = result.findings ?? [];
    return {
      points: [
        usable,
        ...findings(found),
        ...(await use.judge(
          `Review a change for this check: ${sessions.check}`,
          JSON.stringify(found),
          [reviewerQuestion],
        )),
      ],
    };
  },
};

export const agents: Sample[] = [
  shaper,
  ways,
  unknown,
  designer,
  planner,
  tester,
  walker,
  builder,
  reviewer,
];
