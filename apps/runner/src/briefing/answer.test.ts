import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Failure, StageKey } from "@asmodeus/contracts";
import { describe, expect, it } from "vitest";
import type { Run, Step } from "../providers/types.ts";
import { parse, read, shape, type Wanted, wanted } from "./answer.ts";
import { job, stageRun } from "./testing.ts";

const asked = (stage: StageKey, more: Partial<Wanted> = {}): Wanted => ({
  stage,
  second: false,
  failures: [],
  confirms: {},
  ...more,
});
const block = (value: unknown) =>
  `Ready.\n\`\`\`json\n${JSON.stringify(value)}\n\`\`\`\n`;
const handover = { done: ["It"], open: [], needs: [] };
const finding = { text: "Wrong", place: "a.ts:1", blocks: true };
const resultOf = (wanted: Wanted, more: object) => {
  const found = parse(block({ ...handover, ...more }), wanted);
  if (!("result" in found)) throw new Error(found.problem);
  return found.result;
};
it("puts the finished sections in front of what was written after a stop", () => {
  const draft = "## Goal\n\nPay later.";
  const contentOf = (more: object) => {
    const found = resultOf(asked("prd", { draft }), {
      points: [],
      screensChange: true,
      ...more,
    });
    return found.kind === "done" ? found.documents[0]?.content : undefined;
  };
  expect(contentOf({ content: "## Checks\n\nOne" })).toBe(
    "## Goal\n\nPay later.\n\n## Checks\n\nOne",
  );
  // Nothing was missing any more.
  expect(contentOf({})).toBe(draft);
  expect(shape(asked("prd", { draft }))).toContain(
    "only what comes after the finished sections",
  );
});

const problemOf = (wanted: Wanted, more: object) => {
  const found = parse(block({ ...handover, ...more }), wanted);
  return "problem" in found ? found.problem : undefined;
};

it("takes over what an agent looked for and did not find, and never fails for it", () => {
  const all = ["Refund reasons", " ", 7, "Personas", "Fees", "One too many"];
  expect(shape(asked("plan"))).toContain('"notFound"');
  const plan = (notFound: unknown) =>
    resultOf(asked("tests"), { newTests: [], notFound });
  expect(plan(all)).toMatchObject({
    notFound: ["Refund reasons", "Personas", "Fees"],
  });
  for (const nothing of ["Refund reasons", [], null])
    expect(plan(nothing)).not.toHaveProperty("notFound");
  expect(shape(asked("review"))).not.toContain('"notFound"');
  expect(
    resultOf(asked("review"), { findings: [], notFound: all }),
  ).not.toHaveProperty("notFound");
});

const ticket = {
  key: "a",
  title: "One",
  kind: "feature",
  points: [1],
  screenIds: [],
  needs: [],
  repositoryIds: ["r1"],
  size: "small",
  sizeReason: "Little",
  risks: [],
};
const row = { id: "S1", name: "Pay", change: "new", why: "It is asked for" };
const task = {
  key: "a",
  part: "BE",
  repositoryId: "r1",
  files: ["a.ts"],
  dependsOn: [],
};

describe("the answer of an agent", () => {
  it.each<[StageKey, object, string]>([
    ["discovery", { content: "Text" }, "brief"],
    [
      "prd",
      { content: "Text", points: [{ number: 1, text: "A" }] },
      "requirements",
    ],
    ["map", { content: "Text", screens: [row], menu: [] }, "screen_map"],
    ["screens", { content: "Text" }, "screen"],
    ["slicing", { content: "Text", tickets: [ticket] }, "split"],
    ["plan", { content: "Text", tasks: [task] }, "ticket_plan"],
    ["tests", { newTests: [{ file: "a", failsWith: "b" }] }, "tests"],
    ["review", { findings: [finding] }, "findings"],
    ["testing", { checks: [{ check: "AC1", outcome: "passed" }] }, "proof"],
  ])("of the stage %s hands in its document", (stage, more, type) => {
    const result = resultOf(asked(stage), more);
    expect(result).toMatchObject({ kind: "done", handover });
    expect(result.kind === "done" && result.documents[0]?.type).toBe(type);
  });

  it("of a plan names what each task does", () => {
    const named = { ...task, title: "Write the ledger entries" };
    expect(shape(asked("plan"))).toContain('"title"');
    expect(
      resultOf(asked("plan"), { content: "Text", tasks: [named, task] }),
    ).toMatchObject({ tasks: [named, task] });
    expect(
      problemOf(asked("plan"), {
        content: "Text",
        tasks: [{ ...task, title: 3 }],
      }),
    ).toContain("title");
  });

  it("of a build names its new tests, or why there is none", () => {
    expect(
      resultOf(asked("build"), {
        noTest: "A colour",
        looksTheSame: "20 ms before, 5 ms now",
        risks: ["money"],
      }),
    ).toMatchObject({
      documents: [],
      noTest: "A colour",
      looksTheSame: "20 ms before, 5 ms now",
      risks: ["money"],
    });
    expect(
      problemOf(asked("build"), {
        noTest: "No",
        newTests: [{ file: "a", failsWith: "b" }],
      }),
    ).toContain("not both");
  });

  it("of a second reader is findings", () => {
    const result = resultOf(asked("discovery", { second: true }), {
      findings: [],
    });
    expect(result).toMatchObject({
      findings: [],
      documents: [{ type: "findings" }],
    });
  });

  it("of a screen map names each screen once", () => {
    const map = asked("map", { confirms: { menu: [] } });
    expect(shape(map)).not.toContain('"menu"');
    const result = resultOf(map, { content: "Text", screens: [row] });
    expect(result).toMatchObject({ documents: [{ screens: [row] }] });
    const wrong = (screens: object[]) =>
      problemOf(map, { content: "Text", screens });
    expect(wrong([])).toContain("every screen");
    expect(wrong([row, row])).toContain("id of its own");
    expect(wrong([{ ...row, id: "Pay" }])).toContain("such as S1");
    expect(wrong([{ ...row, change: "old" }])).toContain("new, changed");
    expect(wrong([{ ...row, why: "" }])).toContain("why");
  });

  it("of a screen map fits the screens of today", () => {
    const menu = [
      { id: "M1", name: "Payments" },
      { id: "M2", name: "Refunds", under: "M1" },
    ];
    const known = asked("map", { confirms: { menu } });
    const wrong = (...screens: object[]) =>
      problemOf(known, {
        content: "Text",
        screens: screens.map((one, i) => ({ ...row, id: `S${i + 1}`, ...one })),
      });
    const changed = { change: "changed", of: "M2" };
    expect(wrong({ under: "M1" }, { under: "S1" }, changed)).toBeUndefined();
    expect(wrong({ change: "changed" })).toBeUndefined();
    expect(wrong({ under: "M9" })).toContain("under M9, which does not exist");
    expect(wrong({ of: "M1" })).toContain("is new");
    expect(wrong({ ...changed, of: "M9" })).toContain("no screen of today");
    expect(wrong(changed, changed)).toContain("Make them one row");
    expect(wrong({ change: "changed", of: "M1", under: "M2" })).toContain(
      "stands under itself",
    );

    // The first map of an app brings them along.
    const first = asked("map");
    expect(shape(first)).toContain('"menu"');
    const given = { content: "Text", screens: [{ ...row, under: "M2" }] };
    expect(problemOf(first, given)).toContain("menu");
    expect(resultOf(first, { ...given, menu })).toMatchObject({
      documents: [{ menu }],
    });
    expect(
      resultOf(first, { ...given, screens: [row], menu: [] }),
    ).toBeTruthy();
  });

  it("about the document of a person names what is missing", () => {
    const own = wanted(job(), "prd", { own: ["requirements"] });
    expect(own.own).toBe(true);
    expect(shape(own)).not.toContain('"content"');
    const points = [{ number: 1, text: "A" }];
    expect(resultOf(own, { findings: [finding], points })).toMatchObject({
      findings: [finding],
      documents: [{ type: "requirements", points }],
    });
    expect(problemOf(own, { points })).toContain("findings");
    // Another stage writes its document as always.
    expect(wanted(job(), "map", { own: ["requirements"] }).own).toBe(false);
  });

  it("may ask, or say that it is blocked", () => {
    expect(
      parse(
        block({ ask: { question: "May I?", reason: "R", file: ".env" } }),
        asked("build"),
      ),
    ).toEqual({
      result: {
        kind: "ask",
        question: "May I?",
        reason: "R",
        access: { kind: "file", what: ".env" },
      },
    });
    expect(
      parse(block({ blocked: { reason: "R", tried: ["a"] } }), asked("plan")),
    ).toEqual({ result: { kind: "blocked", reason: "R", tried: ["a"] } });
  });

  it("takes a long text only with headings", () => {
    const long = (heading: string) =>
      block({
        content: ["Goal", "Problem", "Open questions"]
          .map((name) => `${heading}${name}\n\n${"word ".repeat(60)}`)
          .join("\n\n"),
        points: [],
        done: [],
        open: [],
        needs: [],
      });
    for (const stage of ["discovery", "prd"] as const) {
      expect(parse(long("## "), asked(stage))).toHaveProperty("result");
      expect(parse(long(""), asked(stage))).toMatchObject({
        problem: expect.stringContaining("no headings"),
      });
    }
    expect(parse(long(""), asked("screens"))).toHaveProperty("result");
  });

  it("takes a brief of one page only", () => {
    const brief = (words: number) =>
      block({
        content: `# A\n# B\n# C\n${"word ".repeat(words - 6)}`,
        done: [],
        open: [],
        needs: [],
      });
    expect(parse(brief(800), asked("discovery"))).toHaveProperty("result");
    expect(parse(brief(801), asked("discovery"))).toMatchObject({
      problem: expect.stringContaining("801 words"),
    });
    expect(
      parse(brief(801), { ...asked("discovery"), draft: "# Kept" }),
    ).toHaveProperty("result");
    expect(parse(brief(801), asked("screens"))).toHaveProperty("result");
  });

  it("asks everything in one round, with answers to choose from", () => {
    const questions = [
      { text: "Who pays?", answers: ["The shop", "The customer"] },
      { text: "How long is it kept?", answers: [] },
    ];
    const round = (all: unknown) =>
      parse(block({ ask: { questions: all, reason: "R" } }), asked("prd"));
    expect(round(questions)).toEqual({
      result: {
        kind: "ask",
        question: "Who pays? How long is it kept?",
        questions,
        reason: "R",
      },
    });
    expect(round([{ text: "Who pays?" }])).toMatchObject({
      result: { questions: [{ text: "Who pays?", answers: [] }] },
    });
    const one = questions[0];
    for (const wrong of [
      [],
      Array(6).fill(one),
      [{ text: "?".repeat(501) }],
      [{ ...one, answers: ["a", "b", "c", "d", "e"] }],
      [{ ...one, answers: ["a".repeat(201)] }],
      ["Who pays?"],
    ])
      expect(round(wrong)).toHaveProperty("problem");
  });

  it("names a closed file only where files are changed, and only as a path", () => {
    const ask = (file: string) =>
      block({ ask: { question: "Is it signed?", reason: "R", file } });
    const sentence = "only if approval changes a file: please provide it";
    expect(parse(ask(sentence), asked("build"))).toMatchObject({
      problem: expect.stringContaining("the path of one file"),
    });
    expect(parse(ask(sentence), asked("slicing"))).toEqual({
      result: { kind: "ask", question: "Is it signed?", reason: "R" },
    });
    expect(parse(ask("src/my pages/a.b.ts"), asked("tests"))).toMatchObject({
      result: { access: { what: "src/my pages/a.b.ts" } },
    });
    expect(shape(asked("build"))).toContain('"file": "only when');
    expect(shape(asked("prd"))).not.toContain('"file": "only when');
  });

  it("takes nothing that the stage does not have", () => {
    const result = resultOf(asked("review"), {
      findings: [],
      testRuns: [{ outcome: "passed" }],
      noTestConfirmed: true,
      noTest: "x",
      commit: "c",
      usage: [],
      tickets: [ticket],
    });
    expect(Object.keys(result).sort()).toEqual([
      "checks",
      "documents",
      "findings",
      "handover",
      "kind",
    ]);
  });

  it("has to say if no test is right, when the builder says so", () => {
    const wanted = asked("review", { confirms: { noTest: true } });
    expect(problemOf(wanted, { findings: [] })).toContain("noTestConfirmed");
    expect(
      resultOf(wanted, { findings: [], noTestConfirmed: false }),
    ).toMatchObject({ noTestConfirmed: false });
    expect(shape(wanted)).toContain("noTestConfirmed");
  });

  it("has to judge each change that a person asked for", () => {
    const wanted = asked("review", {
      confirms: { checks: ["AC1", "AC2"], asked: ["AC2"] },
    });
    const done = { check: "AC2", outcome: "passed" };
    expect(problemOf(wanted, { findings: [] })).toContain("checks");
    for (const checks of [
      [],
      [{ check: "AC1", outcome: "passed" }],
      [done, done],
    ])
      expect(problemOf(wanted, { findings: [], checks })).toContain("AC2");
    expect(resultOf(wanted, { findings: [], checks: [done] })).toMatchObject({
      checks: [done],
    });
    expect(shape(wanted)).toContain(`"check": "AC2"`);
    expect(shape(wanted)).not.toContain("AC1");
    expect(shape(asked("review"))).not.toContain(`"checks"`);
  });

  it("has to say if nothing can be seen, when the builder says so", () => {
    const wanted = asked("review", { confirms: { looksTheSame: true } });
    expect(problemOf(wanted, { findings: [] })).toContain(
      "looksTheSameConfirmed",
    );
    expect(
      resultOf(wanted, { findings: [], looksTheSameConfirmed: false }),
    ).toMatchObject({ looksTheSameConfirmed: false });
  });

  it("can contest only what a review found, until it is final", () => {
    const point = (check: string, final?: boolean): Failure => ({
      check,
      expected: "",
      happened: "",
      log: "",
      tried: [],
      ...(final ? { final } : {}),
    });
    const wanted = asked("build", {
      failures: [point("Review"), point("Tests"), point("Review", true)],
    });
    const contests = (number: number) => ({
      contested: [{ number, reason: "Wanted" }],
    });
    expect(resultOf(wanted, contests(1))).toMatchObject(contests(1));
    for (const number of [2, 3, 4])
      expect(problemOf(wanted, contests(number))).toBeDefined();
  });

  it("of a build may propose rules, when it writes a repository", () => {
    const rule = { path: "AGENTS.md", text: "", why: "Because." };
    const handed = { ruleChanges: [{ ...rule, before: "made up" }] };
    const writes = asked("build", { proposes: true });
    expect(resultOf(writes, handed)).toMatchObject({ ruleChanges: [rule] });
    expect(shape(writes)).toContain('"ruleChanges"');
    for (const other of [asked("build"), asked("review")]) {
      const more = other.stage === "review" ? { findings: [] } : {};
      expect(resultOf(other, { ...handed, ...more })).not.toHaveProperty(
        "ruleChanges",
      );
      expect(shape(other)).not.toContain('"ruleChanges"');
    }
    expect(wanted(job(), "build").proposes).toBe(true);
    expect(wanted(job(), "tests").proposes).toBe(false);
  });

  it("is covered before it goes on", () => {
    const key = "sk-abcdefghijklmnopqrstuvwxyz";
    const result = resultOf(asked("discovery"), { content: `Key: ${key}` });
    expect(JSON.stringify(result)).not.toContain(key);
  });

  it("is the last block, also with a fence inside a text", () => {
    const content = "```json\n{}\n```";
    const found = parse(
      block({ x: 1 }) + block({ ...handover, content }),
      asked("discovery"),
    );
    expect(found).toMatchObject({ result: { documents: [{ content }] } });
  });
});

/** An agent that says one thing in each turn. */
function agent(...says: string[]) {
  const sent: string[] = [];
  const steps: Step[] = [];
  const turn = () => {
    steps.push({ type: "text", text: says.shift() ?? "", cursor: 0 });
    steps.push({ type: "end", outcome: "done", cursor: 0 });
  };
  turn();
  const run = {
    steps: async () => [...steps],
    async send(text: string) {
      sent.push(text);
      turn();
    },
    finished: Promise.resolve({ outcome: "done" }),
  } as unknown as Run;
  return { run, sent };
}
const given = {
  job: job({ failures: [] }),
  stageRun: { ...stageRun, stage: "build" as const },
  token: "t",
};
const good = block({ ...handover, noTest: "A colour" });

describe("reading the answer", () => {
  it("takes the drawn screens with it, and asks for one that is missing", async () => {
    const folder = await mkdtemp(join(tmpdir(), "drawn-"));
    try {
      const drawing = { rows: ["Pay"], files: [] };
      const screens = {
        ...given,
        stageRun: { ...stageRun, stage: "screens" as const },
      };
      const text = block({ ...handover, content: "The screens", facts: [] });
      const { run, sent } = agent(text, text);
      const send = run.send;
      run.send = async (said) => {
        await mkdir(join(folder, "pay"));
        await writeFile(join(folder, "pay/default.html"), "<h1>Pay</h1>");
        await send(said);
      };
      expect(
        await read(screens, run, { folder }, { confirms: { drawing } }),
      ).toMatchObject({
        kind: "done",
        drawn: [{ name: "Pay", fileState: "main", text: "<h1>Pay</h1>" }],
      });
      expect(sent[0]).toContain("pay/default.html is missing");
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  });

  it.each([
    ["no block", "I am done."],
    ["a wrong shape", block({ done: "all" })],
  ])("asks once more in the same chat after %s", async (_, first) => {
    const { run, sent } = agent(first, good);
    expect(await read(given, run, { folder: "/nowhere" }, {})).toMatchObject({
      kind: "done",
    });
    expect(sent).toHaveLength(1);
    expect(sent[0]).toContain("could not take your answer");
  });

  it("gives up after a second wrong answer", async () => {
    const { run, sent } = agent(block({}), "Still nothing.");
    await expect(read(given, run, { folder: "/nowhere" }, {})).rejects.toThrow(
      "that can be used: There is no block",
    );
    expect(sent).toHaveLength(1);
  });

  it("reads the last turn, not an older one", async () => {
    const { run, sent } = agent(good);
    await run.send("A message");
    await read(given, run, { folder: "/nowhere" }, {}).catch(() => {});
    expect(sent[1]).toContain("There is no block");
  });
});

describe("the number of a check", () => {
  const block = (more: object) =>
    `\`\`\`json\n${JSON.stringify({ done: [], open: [], needs: [], ...more })}\n\`\`\``;
  const newTests = (checks: string[], ...given: (string | undefined)[]) => {
    const asked = wanted(job(), "build", { checks });
    const found = parse(
      block({
        newTests: given.map((check) => ({
          file: "a",
          failsWith: "b",
          ...(check ? { check } : {}),
        })),
      }),
      asked,
    );
    if (!("result" in found) || found.result.kind !== "done") return found;
    return found.result.newTests?.map((one) => one.check);
  };

  it("is asked of a build, filled in when there is one, and dropped when unknown", () => {
    expect(shape(wanted(job(), "review"))).toContain(
      "for a person who does not read code",
    );
    expect(shape(wanted(job(), "build", { checks: ["AC7"] }))).toContain(
      `"check": "AC7"`,
    );
    expect(shape(wanted(job(), "build"))).not.toContain(`"check"`);
    expect(newTests(["AC1"], undefined, "AC9")).toEqual(["AC1", undefined]);
    expect(newTests(["AC1", "AC2"], undefined, "AC2")).toEqual([
      undefined,
      "AC2",
    ]);
  });
});

it("wants to know what happens to each part of a prototype", () => {
  const wanted = asked("slicing", { confirms: { promotes: true } });
  const of = (more: object) =>
    problemOf(wanted, { content: "Text", tickets: [{ ...ticket, ...more }] });
  const range = { low: 1, high: 2 };
  expect(of({ range })).toContain("fromPrototype");
  expect(of({ fromPrototype: "keep" })).toContain("range");
  expect(of({ fromPrototype: "burn", range })).toContain("keep, change, again");
  expect(of({ fromPrototype: "keep", range })).toBeUndefined();
});

describe("the same change in many places", () => {
  const search = { paths: ["src/**"], contains: "Sie", gone: true };
  const place = { repositoryId: "r1", part: "WEB", search, shared: ["w.json"] };
  const content = "# Rule";

  it("takes the agents that a plan names, when it was offered some", () => {
    const plan = { ...asked("plan"), confirms: { agents: true } };
    const given = { content, batch: [place], agents: ["own-a"] };
    expect(resultOf(plan, given)).toMatchObject({ agents: ["own-a"] });
    expect(resultOf(asked("plan"), given)).not.toHaveProperty("agents");
  });

  it("is planned with a search, in the place of tasks", () => {
    const plan = asked("plan");
    expect(shape(plan)).toContain('"batch"');
    expect(resultOf(plan, { content, batch: [place] })).toMatchObject({
      batch: [place],
    });
    for (const [more, says] of [
      [{ batch: [place], tasks: [] }, "one of the two"],
      [{}, "one of the two"],
      [{ batch: [] }, "one search for each repository"],
      [
        { batch: [{ ...place, search: { paths: ["a"], gone: true } }] },
        "needs “contains”",
      ],
      [{ batch: [{ ...place, search: { paths: [] } }] }, "1 to 50"],
      [
        { batch: [{ ...place, search: { paths: ["x".repeat(501)] } }] },
        "too long",
      ],
      [{ batch: [{ ...place, part: "web" }] }, "capital letters"],
    ] as const)
      expect(problemOf(plan, { content, ...more })).toContain(says);
  });

  it("is built with reasons for what stays, and without new tests", () => {
    const leftOut = [{ file: "a.ts", reason: "A name." }];
    const build = asked("build", { confirms: { places: true } });
    expect(shape(build)).toContain('"leftOut"');
    expect(shape(build)).not.toContain('"newTests"');
    expect(resultOf(build, { leftOut })).toMatchObject({ leftOut });
    expect(shape(asked("build"))).not.toContain('"leftOut"');
  });

  it("is made by a script when it is exact", () => {
    const script = { text: "// change", search };
    const first = asked("build", { confirms: { script: "first" } });
    expect(problemOf(first, { noTest: "None" })).toContain("by a script");
    expect(resultOf(first, { script, noTest: "None" })).toMatchObject({
      script,
    });
    const again = asked("build", { confirms: { script: "again" } });
    expect(problemOf(again, { noTest: "None" })).toBeUndefined();
  });

  it("is told what is wrong once, and the second answer counts", async () => {
    const heard: boolean[] = [];
    const text = block({ ...handover, leftOut: [] });
    const { run, sent } = agent(text, text);
    const result = await read(
      given,
      run,
      { folder: "" },
      {
        confirms: { places: true },
        judge: async (found, last) => {
          heard.push(last);
          return last ? { result: found } : { problem: "b.ts is missing." };
        },
      },
    );
    expect(heard).toEqual([false, true]);
    expect(sent[0]).toContain("b.ts is missing.");
    expect(result).toMatchObject({ kind: "done" });
  });
});
