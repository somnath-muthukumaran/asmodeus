// What an agent suggests for a text, checked against the text.
import type { Document, ProposedChange } from "@asmodeus/contracts";

const kinds: ProposedChange["kind"][] = ["change", "add", "remove"];
const most = 40;
const longest = 1000;

type Proposed = { text: string; changes: ProposedChange[] };

const pointOf = (text: string) => {
  const number = /^ {0,3}(\d{1,9})[.)]\s/.exec(text)?.[1];
  return number === undefined ? undefined : Number(number);
};

/** The text as an agent reads it: each part with its number in front. */
export const numbered = (document: Document) =>
  (document.parts ?? [])
    .map((part, at) => `[${at + 1}] ${part.text}`)
    .join("\n\n");

/** The suggestions of an answer, or what is wrong with it. */
export function propose(
  answer: string,
  document: Document,
): Proposed | { wrong: string } {
  let found: Record<string, unknown> | null;
  try {
    found = JSON.parse(
      answer.slice(answer.indexOf("{"), answer.lastIndexOf("}") + 1),
    );
  } catch {
    return { wrong: "It is not JSON." };
  }
  const { text = "", changes: given = [] } = found ?? {};
  if (typeof text !== "string") return { wrong: "“text” has to be a text." };
  if (!Array.isArray(given)) return { wrong: "“changes” has to be a list." };
  if (!text.trim() && !given.length)
    return { wrong: "Suggest a change, or say in “text” why there is none." };
  if (given.length > most) return { wrong: `At most ${most} changes.` };
  const parts = document.parts ?? [];
  let last = Math.max(
    document.lastPoint ?? 0,
    0,
    ...parts.map((part) => pointOf(part.text) ?? 0),
  );
  const touched = new Set<number>();
  const changes: ProposedChange[] = [];
  for (const one of given) {
    const change = (one ?? {}) as Record<string, unknown>;
    const kind = change.kind as ProposedChange["kind"];
    if (!kinds.includes(kind))
      return { wrong: `“kind” has to be one of: ${kinds.join(", ")}.` };
    const at = change.part as number;
    const part = Number.isInteger(at) ? parts[at - 1] : undefined;
    if (!part)
      return { wrong: `“part” has to be a number from 1 to ${parts.length}.` };
    if (typeof change.why !== "string" || !change.why.trim())
      return { wrong: "“why” has to be a text." };
    const why = change.why.trim().slice(0, longest);
    if (kind !== "add") {
      if (touched.has(at))
        return { wrong: `Part ${at} has two suggestions. Make it one.` };
      touched.add(at);
    }
    if (kind === "remove") {
      changes.push({ kind, partId: part.id, why });
      continue;
    }
    if (typeof change.text !== "string" || !change.text.trim())
      return { wrong: "“text” of a change has to be a text." };
    // Its number in front is ours, not a part of the text.
    const words = change.text.replace(/^\[\d+\] /, "").trimEnd();
    const number = pointOf(words);
    if (kind === "change") {
      if (words.trim() === part.text.trim())
        return { wrong: `The new text of part ${at} is the same as before.` };
      const before = pointOf(part.text);
      if (before !== number)
        return {
          wrong:
            before === undefined
              ? `Part ${at} is no numbered point, so its new text cannot begin with a number.`
              : `Part ${at} is point ${before} and has to begin with “${before}. ”.`,
        };
    } else if (number !== undefined && number <= last)
      return {
        wrong: `The next new point has the number ${last + 1}, because ${number} was used before.`,
      };
    if (kind === "add" && number !== undefined) last = number;
    changes.push({ kind, partId: part.id, text: words, why });
  }
  return { text: text.trim(), changes };
}
