// Whether an idea like the one that is being written exists already. Only from
// what the person may see anyway.
import type { Idea } from "@asmodeus/contracts";

/** Words that say nothing about what an idea is about. */
const common = new Set(
  "about after again allow before better change could every faster first from have into like make more need page show should some than that their them then there this user users want when where which while with without would your".split(
    " ",
  ),
);

const wordsOf = (text: string) =>
  new Set(
    text
      .toLowerCase()
      .split(/[^\p{L}\p{N}]+/u)
      .filter((word) => word.length >= 4 && !common.has(word))
      // “refund” and “refunds” are the same word here.
      .map((word) => word.slice(0, 5)),
  );

/** The idea that shares the most words with a title. Half of them have to. */
export function alike(title: string, ideas: Idea[]): Idea | undefined {
  const words = wordsOf(title);
  let best: Idea | undefined;
  let most = 0;
  for (const idea of ideas) {
    const others = wordsOf(idea.title);
    const shared = [...words].filter((word) => others.has(word)).length;
    const part = shared / Math.max(1, Math.min(words.size, others.size));
    if (part >= 0.5 && shared > most) {
      best = idea;
      most = shared;
    }
  }
  return best;
}
