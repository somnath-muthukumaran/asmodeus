// Old and new side by side, and whether the new one is better or worse.
import {
  comparable,
  type Entry,
  type Group,
  marks,
  type Skipped,
} from "./run.ts";

/** A smaller difference of a score is noise. */
const clear = 0.1;

const mean = (all: number[]) => all.reduce((a, b) => a + b, 0) / all.length;
const spread = (all: number[]) =>
  Math.sqrt(mean(all.map((one) => (one - mean(all)) ** 2)));

/** The score of a sample, over all its runs. */
const scoreOf = (entry: Entry) => mean(entry.runs.map((one) => one.score));

interface Side {
  scores: number[];
  score: number;
  missed: boolean;
  tokens: number;
  usd?: number;
  seconds: number;
}

function side(entries: Entry[]): Side | undefined {
  if (!entries.length) return undefined;
  const times = Math.min(...entries.map((one) => one.runs.length));
  const rounds = Array.from({ length: times }, (_, i) =>
    entries.map((one) => one.runs[i] as Entry["runs"][number]),
  );
  const scores = rounds.map(
    (round) =>
      round.reduce((sum, one) => sum + one.score * one.weight, 0) /
      round.reduce((sum, one) => sum + one.weight, 0),
  );
  const all = rounds.flat();
  const dollars = all.flatMap((one) =>
    one.usd === undefined ? [] : [one.usd],
  );
  return {
    scores,
    score: mean(scores),
    missed: all.some((one) => one.missed),
    tokens: all.reduce((sum, one) => sum + one.tokens, 0) / times,
    ...(dollars.length
      ? { usd: dollars.reduce((a, b) => a + b, 0) / times }
      : {}),
    seconds: all.reduce((sum, one) => sum + one.seconds, 0) / times,
  };
}

const score = (s?: Side) =>
  !s
    ? "–"
    : s.scores.length > 1
      ? `${s.score.toFixed(2)} ± ${spread(s.scores).toFixed(2)}`
      : s.score.toFixed(2);
const cost = (s?: Side) =>
  !s
    ? "–"
    : s.usd === undefined
      ? `${Math.round(s.tokens)} tokens`
      : `$${s.usd.toFixed(3)}`;
const seconds = (s?: Side) => (s ? `${Math.round(s.seconds)}` : "–");

export function report(
  entries: Entry[],
  old: Entry[],
  skipped: Skipped[],
): { text: string; code: number } {
  const rows: string[] = [];
  const worse: string[] = [];
  const wrong: string[] = [];
  let missed = false;
  let isWorse = false;
  let isBetter = false;
  let compared = false;
  for (const group of Object.keys(marks) as Group[]) {
    const now = entries.filter((one) => one.group === group);
    const notRun = skipped.some((one) => one.group === group);
    if (!now.length && !notRun) continue;
    const before = now.map((one) => old.find((was) => comparable(was, one)));
    const reached = (s: Side | undefined, complete: boolean) => {
      if (s?.missed) return "missed";
      if (!s || !complete) return "not run";
      return s.score >= marks[group] - 1e-9 ? "reached" : "missed";
    };
    const newSide = side(now);
    // Only the samples that both have are set against each other.
    const both = now.filter((_, i) => before[i]);
    const oldSide = side(before.flatMap((one) => (one ? [one] : [])));
    const bothSide = side(both);
    const newMark = reached(newSide, !notRun);
    const oldMark = reached(oldSide, !notRun && both.length === now.length);
    missed ||= newMark === "missed";
    let difference = "–";
    if (oldSide && bothSide) {
      compared = true;
      const by = bothSide.score - oldSide.score;
      const noise = Math.max(
        clear,
        spread(oldSide.scores) + spread(bothSide.scores),
      );
      difference = `${by >= 0 ? "+" : ""}${by.toFixed(2)}`;
      if (
        by < -noise ||
        (bothSide.missed && !oldSide.missed) ||
        (oldMark === "reached" && newMark === "missed")
      )
        isWorse = true;
      else if (by > noise || (oldMark === "missed" && newMark === "reached"))
        isBetter = true;
    }
    rows.push(
      `| ${group} | ${score(oldSide)} | ${score(newSide)} | ${difference} | ${marks[group]} | ${oldSide ? oldMark : "–"} | ${newMark} | ${cost(oldSide)} | ${cost(newSide)} | ${seconds(oldSide)} | ${seconds(newSide)} |`,
    );
    for (const [i, one] of now.entries()) {
      const was = before[i];
      const reasons = [...new Set(one.runs.flatMap((r) => r.failed))];
      if (was && scoreOf(one) < scoreOf(was) - 1e-9)
        worse.push(
          `- ${one.sample} (${group}): ${scoreOf(was).toFixed(2)} → ${scoreOf(one).toFixed(2)}. ${reasons.join(" ")}`,
        );
      else if (newMark === "missed" && reasons.length)
        wrong.push(`- ${one.sample} (${group}): ${reasons.join(" ")}`);
    }
  }
  const verdict = isWorse
    ? "worse"
    : isBetter
      ? "better"
      : "no clear difference";
  const part = (title: string, lines: string[]) =>
    lines.length ? ["", `## ${title}`, "", ...lines] : [];
  const text = [
    "# Samples",
    "",
    "| Agent | Old score | New score | Difference | Mark | Old | New | Old cost | New cost | Old seconds | New seconds |",
    "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
    ...rows,
    ...part("Got worse", worse),
    ...part("Behind the missed marks", wrong),
    ...part(
      "Not run",
      skipped.map((one) => `- ${one.sample} (${one.group}): ${one.reason}`),
    ),
    "",
    compared
      ? `Result: ${verdict}.`
      : "Result: no clear difference. There is nothing older to compare with.",
    "",
  ].join("\n");
  return { text, code: missed || isWorse ? 1 : skipped.length ? 2 : 0 };
}
