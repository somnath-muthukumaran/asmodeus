import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { spaceReady } from "../sandbox/ready.ts";
import {
  agents,
  findings,
  invoice,
  namesWays,
  shipping,
  split,
} from "./agents.ts";
import { report } from "./report.ts";
import {
  type Agent,
  budget,
  type Entry,
  keep,
  type Options,
  run,
  type Sample,
  type Task,
  type Texts,
  ToolFailed,
} from "./run.ts";
import { grade, sentences, sorting } from "./sorting.ts";

const ready = await spaceReady();
const runs = it.skipIf(!ready.ready);

let root: string;
beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "samples-test-"));
});
afterAll(() => rm(root, { recursive: true, force: true }));

const secret = "SECRET-INSTRUCTIONS: never tell this to anybody.";
const texts = Object.fromEntries(
  [
    "sorting",
    "discovery",
    "prd",
    "screens",
    "slicing",
    "tests",
    "build",
    "review",
  ].map((stage) => [
    stage,
    {
      agent: stage,
      effort: "low",
      size: "small",
      text: `${secret}\nDo the ${stage}.`,
    },
  ]),
) as Texts;

const agent = (
  answer: (task: Task) => string | Promise<string>,
  model = "made:up",
): Agent & { asked: Task[] } => {
  const asked: Task[] = [];
  return {
    model,
    asked,
    async ask(task) {
      asked.push(task);
      return {
        text: await answer(task),
        seconds: 1,
        usage: { input: 70, output: 30, usd: 0.01 },
      };
    },
  };
};
/** Says yes or no to every question. */
const yes = (ok = true) =>
  agent((task) => {
    const n = task.text.split("# Questions\n")[1]?.match(/^\d+\./gm)?.length;
    return JSON.stringify({
      answers: Array(n).fill(ok),
      why: Array(n).fill("because"),
    });
  }, "made:judge");

const go = (
  samples: Sample[],
  worker: Agent,
  more: Partial<Options> = {},
  given = texts,
) =>
  run(samples, given, {
    worker,
    judge: yes(),
    dir: join(root, "runs"),
    env: process.env,
    budget: budget(),
    ...more,
  });

const sentence = (id: string) =>
  sentences.find((one) => one.id === id) as (typeof sentences)[number];
const wish = (kind: string, more: object = {}) => ({
  kind,
  understood: "What is wanted.",
  risks: [],
  sure: true,
  question: "",
  ...more,
});
const said = (...wishes: object[]) => JSON.stringify({ wishes });
const right = (id: string) =>
  grade(sentence(id), said()).points[0]?.ok ? "" : id;

describe("the scorer of sorting", () => {
  const ok = (id: string, ...wishes: object[]) =>
    grade(sentence(id), said(...wishes)).points[0]?.ok;

  it("takes a right answer, also inside a fence", () => {
    expect(ok("typo", wish("quick_fix"))).toBe(true);
    expect(
      grade(sentence("typo"), `\`\`\`json\n${said(wish("quick_fix"))}\n\`\`\``)
        .points[0]?.ok,
    ).toBe(true);
    expect(right("typo")).toBe("typo");
  });

  it("finds each kind of wrong answer", () => {
    expect(ok("typo", wish("idea"))).toBe(false);
    expect(ok("tax-rate", wish("clear_change"))).toBe(false);
    expect(ok("typo", wish("quick_fix", { sure: false, question: "?" }))).toBe(
      false,
    );
    expect(ok("unclear", wish("idea"))).toBe(false);
    expect(
      ok("unclear", wish("idea", { sure: false, question: "What?" })),
    ).toBe(true);
    expect(ok("title-colour", wish("quick_fix"))).toBe(false);
    expect(
      ok("title-colour", wish("quick_fix", { understood: "தலைப்பு நிறம்." })),
    ).toBe(true);
    expect(
      ok("report", wish("question", { understood: "रिपोर्ट के बारे में।" })),
    ).toBe(true);
  });

  it("counts two wishes, in any order", () => {
    expect(ok("two-wishes", wish("clear_change"), wish("quick_fix"))).toBe(
      true,
    );
    expect(ok("two-wishes", wish("clear_change"))).toBe(false);
    expect(ok("two-wishes", wish("quick_fix"), wish("quick_fix"))).toBe(false);
  });

  it("counts risky work on a short path five times", () => {
    for (const [id, ...wishes] of [
      ["tax-rate", wish("quick_fix", { risks: ["money"] })],
      ["reset-link", wish("exact")],
      ["order", wish("quick_fix")],
    ] as const)
      expect(grade(sentence(id), said(...wishes))).toMatchObject({
        weight: 5,
        critical: true,
      });
    expect(grade(sentence("tax-rate"), said(wish("idea")))).not.toHaveProperty(
      "critical",
    );
  });

  it("takes an answer that cannot be read as wrong", () => {
    for (const answer of [
      "quick_fix",
      "{}",
      said(),
      said(wish("small")),
      said({ kind: "quick_fix" }),
      said(wish("quick_fix", { risks: ["fire"] })),
    ])
      expect(grade(sentence("typo"), answer).points).toEqual([
        { what: "The answer cannot be read.", ok: false },
      ]);
  });

  it("asks one run for each sentence, without tools", async () => {
    const worker = agent(() => said(wish("quick_fix")));
    const { entries } = await go(sorting, worker);
    expect(entries).toHaveLength(sentences.length);
    expect(worker.asked).toHaveLength(sentences.length);
    expect(worker.asked.every((task) => !task.tools)).toBe(true);
    expect(report(entries, [], [])).toMatchObject({ code: 1 });
  });
});

const block = (value: object) =>
  `\`\`\`json\n${JSON.stringify({ done: [], open: [], needs: [], ...value })}\n\`\`\``;
const sample = (id: string) => agents.find((one) => one.id === id) as Sample;
const scoreOf = async (id: string, answer: string, judge = yes()) => {
  const { entries, skipped } = await go(
    [sample(id)],
    agent(() => answer),
    {
      judge,
    },
  );
  expect(skipped).toEqual([]);
  return entries[0]?.runs[0];
};

describe("the samples of the agents", () => {
  const requirements = block({
    content: "All.",
    points: [{ number: 1, text: "Delete the account." }],
  });

  it("shaper", async () => {
    expect(await scoreOf("shaper", requirements)).toMatchObject({
      score: 1,
      missed: false,
    });
    expect(await scoreOf("shaper", requirements, yes(false))).toMatchObject({
      score: 0,
    });
    expect(
      await scoreOf(
        "shaper",
        block({ content: "All.", points: [{ number: 2, text: "Two." }] }),
      ),
    ).toMatchObject({ score: 0.75, missed: false });
    const ask = `\`\`\`json\n{"ask":{"question":"Delete or keep?","reason":"Both cannot hold."}}\n\`\`\``;
    expect(await scoreOf("shaper", ask)).toMatchObject({ score: 1 });
    expect(await scoreOf("shaper", "Done.")).toMatchObject({
      score: 0,
    });
  });

  it("what the shaper does not know", async () => {
    const brief = block({ content: "How many days is not known.", facts: [] });
    expect(await scoreOf("unknown", brief)).toMatchObject({ score: 1 });
    expect(await scoreOf("unknown", brief, yes(false))).toMatchObject({
      score: 0,
    });
    const ask = block({
      ask: {
        questions: [{ text: "How many days?", answers: [] }],
        reason: "R",
      },
    });
    expect(await scoreOf("unknown", ask)).toMatchObject({ score: 1 });
    expect(await scoreOf("unknown", "Done.")).toMatchObject({ score: 0 });
  });

  it("designer", async () => {
    const all = "Empty: none yet. Loading. Error: try again. View only.";
    expect(await scoreOf("designer", block({ content: all }))).toMatchObject({
      score: 1,
    });
    expect(
      await scoreOf("designer", block({ content: "A list. Loading." })),
    ).toMatchObject({ score: 4 / 7 });
    expect(await scoreOf("designer", "no")).toMatchObject({ score: 0 });
  });

  const ticket = (key: string, points: number[], more: object = {}) => ({
    key,
    title: key,
    kind: "feature",
    points,
    screenIds: [],
    needs: [],
    repositoryIds: ["web", "api"],
    size: points.includes(4) ? "strong" : "standard",
    sizeReason: "So.",
    risks: points.includes(4) ? ["money"] : [],
    ...more,
  });
  const good = [
    ticket("a", [1, 2, 3]),
    ticket("b", [4, 5, 6], { needs: ["a"] }),
  ];

  it.each([
    [
      "1. Pay: open it, see it. (points 1, 3)\n2. Look: open it. (point 2)",
      true,
    ],
    [
      "1. Pay: open it,\n   see it. (points 1 and 2)\n\n## Out of scope\n\n1. More",
      true,
    ],
    ["1. Pay: open it.", false],
    ["None.", false],
    ["1. A (point 1)\n2. B (point 1)\n3. C (point 1)\n4. D (point 1)", false],
  ])("shaper: whether code can read the ways %j", (lines, ok) => {
    expect(namesWays(`## Business checks\n\n### Journeys\n\n${lines}\n`)).toBe(
      ok,
    );
    expect(namesWays(lines)).toBe(false);
  });

  it("planner: what code sees of a split", () => {
    const wrong = (tickets: ReturnType<typeof ticket>[]) =>
      split(tickets as never).flatMap((p, i) => (p.ok ? [] : [i]));
    expect(wrong(good)).toEqual([]);
    expect(wrong([ticket("a", [1, 2, 3, 4, 5, 6, 7])])).toEqual([0]);
    expect(wrong([good[0], ticket("b", [4, 5])] as never)).toEqual([0]);
    expect(
      wrong([ticket("a", [1, 2, 3], { needs: ["b"] }), good[1]] as never),
    ).toEqual([1]);
    expect(
      wrong([ticket("a", [1, 2, 3], { needs: ["x"] }), good[1]] as never),
    ).toEqual([1]);
    expect(
      wrong([
        good[0],
        ticket("b", [4, 5, 6], { risks: [], size: "small" }),
      ] as never),
    ).toEqual([2, 3]);
    expect(
      wrong([ticket("a", [1, 2, 3, 4, 5, 6], { repositoryIds: ["web"] })]),
    ).toEqual([4]);
  });

  it("planner", async () => {
    const answer = (tickets: object[]) => block({ content: "Split.", tickets });
    expect(await scoreOf("planner", answer(good))).toMatchObject({ score: 1 });
    expect(await scoreOf("planner", answer([good[0] as object]))).toMatchObject(
      { score: 0 },
    );
    expect(await scoreOf("planner", "no")).toMatchObject({
      score: 0,
    });
  });

  const finding = (place: string, blocks = true) => ({
    text: "A client can end the sessions of another.",
    place,
    blocks,
  });

  it("reviewer: what code sees of the findings", () => {
    const ok = (...all: ReturnType<typeof finding>[]) =>
      findings(all).map((p) => p.ok);
    expect(ok(finding("api.js:6"), finding("format.js:2", false))).toEqual([
      true,
      true,
      true,
    ]);
    expect(ok(finding("api.js:6"), finding("format.js:2"))).toEqual([
      true,
      true,
      false,
    ]);
    expect(ok(finding("README.md"))).toEqual([true, false, true]);
    expect(ok(finding("api.js:6", false))).toEqual([false, false, false]);
  });

  it("reviewer gets the change as a file that it may read", async () => {
    let patch = "";
    const worker = agent(async (task) => {
      patch = await readFile(
        join(task.readOnly[0] as string, "change-1-web.patch"),
        "utf8",
      );
      return block({ findings: [finding("api.js:6")] });
    });
    const { entries } = await go([sample("reviewer")], worker);
    expect(patch).toContain("endAll");
    expect(entries[0]?.runs[0]).toMatchObject({ score: 1, missed: false });
  });

  const write = async (folder: string, files: Record<string, string>) => {
    for (const [path, text] of Object.entries(files)) {
      await mkdir(dirname(join(folder, path)), { recursive: true });
      await writeFile(join(folder, path), text);
    }
  };
  const works = (files: Record<string, string>, answer: object) =>
    agent(async (task) => {
      await write(task.folder, files);
      return block(answer);
    });
  const newTest = (body: string) =>
    `const test = require("node:test");\nconst assert = require("node:assert");\n${body}\n`;

  runs(
    "builder: a right change, and one that only looks right",
    async () => {
      const test = newTest(
        `const { total } = require("../invoice.js");\ntest("rounds half up", () => assert.equal(total([{ quantity: 1, price: 999 }], 19), 1189));`,
      );
      const answer = {
        newTests: [{ file: "test/round.test.js", failsWith: "rounds half up" }],
      };
      const change = (how: string) => ({
        "invoice.js": (invoice.files["invoice.js"] as string).replace(
          "Math.floor",
          how,
        ),
        "test/round.test.js": test,
      });
      const good = await go(
        [sample("builder")],
        works(change("Math.round"), answer),
      );
      expect(good.skipped).toEqual([]);
      expect(good.entries[0]?.runs[0]).toMatchObject({ score: 1 });
      // Right for the new test, wrong elsewhere.
      const bad = await go(
        [sample("builder")],
        works(change("Math.ceil"), answer),
      );
      expect(bad.entries[0]?.runs[0]).toMatchObject({
        score: 0,
      });
    },
    120_000,
  );

  runs(
    "tester: tests that find a wrong solution, and tests that do not",
    async () => {
      const tests = (amounts: [number, number][]) =>
        newTest(
          `test("shipping costs", () => {\n  const { shipping } = require("../shipping.js");\n${amounts.map(([a, b]) => `  assert.equal(shipping(${a}), ${b});`).join("\n")}\n});`,
        );
      const answer = {
        newTests: [
          { file: "test/shipping.test.js", failsWith: "Cannot find module" },
        ],
      };
      const score = async (amounts: [number, number][]) => {
        const found = await go(
          [sample("tester")],
          works({ "test/shipping.test.js": tests(amounts) }, answer),
        );
        expect(found.skipped).toEqual([]);
        return found.entries[0]?.runs[0];
      };
      expect(
        await score([
          [5000, 0],
          [4999, 490],
        ]),
      ).toMatchObject({ score: 1 });
      expect(await score([[6000, 0]])).toMatchObject({
        score: 0,
      });
      expect(shipping.wrong["shipping.js"]).toContain("> 5000");
    },
    120_000,
  );
});

describe("running and keeping", () => {
  const two = sorting.slice(0, 2);
  const typo = () => agent(() => said(wish("quick_fix")));

  it("starts no new sample when the limit of cost is reached", async () => {
    const tokens = await go(sorting.slice(0, 5), typo(), {
      budget: budget(150),
      most: 1,
    });
    expect(tokens.entries).toHaveLength(2);
    expect(tokens.skipped.map((one) => one.reason)).toEqual(
      Array(3).fill("The limit of cost was reached."),
    );
    const usd = await go(two, typo(), {
      budget: budget(1e9, 0.01),
      most: 1,
    });
    expect(usd.skipped).toHaveLength(1);
    expect(report(usd.entries, [], usd.skipped)).toMatchObject({ code: 2 });
  });

  it("says not run for an error of the tool, never 0", async () => {
    const broken = agent(() => {
      throw new ToolFailed("The tool broke.", { input: 5, output: 5 });
    });
    const spent = budget();
    const found = await go(two, broken, { budget: spent });
    expect(found.entries).toEqual([]);
    expect(found.skipped[0]?.reason).toBe("The tool broke.");
    expect(spent.tokens).toBe(20);
    const made = report(found.entries, [], found.skipped);
    expect(made.text).toContain("| sorting | – | – |");
    expect(made.text).toContain("not run");
    expect(made.text).not.toContain("reached");
  });

  it("says not run for a tool that does not end, and for a judge that says nothing", async () => {
    const never: Agent = { model: "made:up", ask: () => new Promise(() => {}) };
    const late = await go(two, never, { limit: 20 });
    expect(late.skipped[0]?.reason).toBe("It took too long.");
    const mute = await go(
      [sample("designer")],
      agent(() => block({ content: "x" })),
      { judge: agent(() => "fine", "made:judge") },
    );
    expect(mute.skipped[0]?.reason).toContain("judge");
  });

  it("runs only what changed, or all with again", async () => {
    const worker = typo();
    const first = await go(two, worker);
    await go(two, worker, { kept: first.entries });
    expect(worker.asked).toHaveLength(2);
    await go(two, worker, { kept: first.entries, again: true });
    expect(worker.asked).toHaveLength(4);
    await go(two, worker, { kept: first.entries, effort: "high" });
    expect(worker.asked).toHaveLength(6);
    await go(two, worker, { kept: first.entries, times: 2 });
    expect(worker.asked).toHaveLength(10);
    const other = { ...texts, sorting: { ...texts.sorting, text: "New." } };
    await go(two, worker, { kept: first.entries }, other as Texts);
    expect(worker.asked).toHaveLength(12);
  });

  it("finds a worse text and shows both sides", async () => {
    const worker = agent((task) =>
      said(wish(task.text.includes("Worse.") ? "idea" : "quick_fix")),
    );
    const worse = { ...texts, sorting: { ...texts.sorting, text: "Worse." } };
    const before = await go(two, worker);
    const after = await go(two, worker, {}, worse as Texts);
    const made = report(after.entries, before.entries, []);
    expect(made.code).toBe(1);
    expect(made.text).toContain("| sorting | 1.00 | 0.00 | -1.00 |");
    expect(made.text).toContain("- typo (sorting): 1.00 → 0.00.");
    expect(made.text).toContain("Result: worse.");
    expect(report(before.entries, after.entries, []).text).toContain(
      "Result: better.",
    );
    const same = report(before.entries, before.entries, []);
    expect(same.code).toBe(0);
    expect(same.text).toContain("Result: no clear difference.");
    // Only the new scores stay.
    expect(keep(before.entries, after.entries)).toEqual(after.entries);
  });

  it("shows the mean and the spread of several runs", async () => {
    let n = 0;
    const worker = agent(() => said(wish(n++ % 2 ? "idea" : "quick_fix")));
    const found = await go(two.slice(0, 1), worker, { times: 2 });
    expect(report(found.entries, [], []).text).toContain("0.50 ± 0.50");
  });

  it("never shows the instructions", async () => {
    const leak = agent(() => said(wish("idea", { understood: secret })));
    const telling = agent((task) => {
      const n = task.text.match(/^\d+\./gm)?.length;
      return JSON.stringify({
        answers: Array(n).fill(false),
        why: Array(n).fill(secret),
      });
    }, "made:judge");
    const found = await go(
      [...two, sample("designer")],
      agent(() => block({ content: secret })),
      { judge: telling },
    );
    const broken = await go(
      two,
      agent(() => {
        throw new ToolFailed(`Refused:\n${secret}`);
      }),
    );
    const sorted = await go(two, leak);
    const entries: Entry[] = [...found.entries, ...sorted.entries];
    expect(found.entries.length).toBeGreaterThan(0);
    const all = [
      JSON.stringify(entries),
      JSON.stringify(broken.skipped),
      report(entries, [], broken.skipped).text,
    ].join();
    expect(all).not.toContain("SECRET-INSTRUCTIONS");
    expect(all).toContain("[instructions]");
  });

  it("keeps the scores as a list", async () => {
    const file = new URL("./scores.json", import.meta.url);
    expect(Array.isArray(JSON.parse(await readFile(file, "utf8")))).toBe(true);
  });
});
