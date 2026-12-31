// The instructions of an agent are one Markdown text. Known headings are shown
// and edited as sections. Nothing of the text is lost on the way there and back.
import type { Part } from "@asmodeus/ui";

export const sections = [
  { key: "Role", hint: "Who the agent is, and what it is responsible for" },
  { key: "How it works", hint: "The steps, in their order" },
  { key: "Rules: always", hint: "What it does every time" },
  { key: "Rules: never", hint: "What it must not do" },
  { key: "Done when", hint: "How it knows that the work is finished" },
  { key: "Hands over", hint: "What it says at the end, and to whom" },
] as const;
export type Section = (typeof sections)[number]["key"];
export type Sections = Partial<Record<Section, string>>;

const known = new Map<string, Section>(
  sections.map(({ key }) => [key.toLowerCase(), key]),
);

/** A text without known headings is all Role. Other headings stay in the text. */
export function toSections(text: string): Sections {
  const found: Sections = {};
  let at: Section = "Role";
  let lines: string[] = [];
  let code = false;
  const close = () => {
    const words = lines.join("\n").trim();
    if (words) found[at] = found[at] ? `${found[at]}\n\n${words}` : words;
    lines = [];
  };
  for (const line of text.split("\n")) {
    if (/^\s*(```|~~~)/.test(line)) code = !code;
    const next = code
      ? undefined
      : known.get(/^##\s+(.+?)\s*$/.exec(line)?.[1]?.toLowerCase() ?? "");
    if (next) {
      close();
      at = next;
    } else lines.push(line);
  }
  close();
  return found;
}

/** Without other sections the role needs no heading. */
export function toText(from: Sections): string {
  const filled = sections.flatMap(({ key }) => {
    const words = from[key]?.trim();
    return words ? [{ key, words }] : [];
  });
  return filled.length === 1 && filled[0]?.key === "Role"
    ? filled[0].words
    : filled.map(({ key, words }) => `## ${key}\n\n${words}`).join("\n\n");
}

/** Paragraphs and the points of lists, each a piece of its own. */
function pieces(text: string): string[] {
  const all: string[] = [];
  let open = false;
  let code = false;
  for (const line of text.split("\n")) {
    const fence = /^\s*(```|~~~)/.test(line);
    const starts = !code && /^\s{0,3}([-*+•]\s|\d+[.)]\s|#{1,6}\s)/.test(line);
    if (!line.trim() && !code) {
      open = false;
      continue;
    }
    if (open && !starts) all[all.length - 1] += `\n${line}`;
    else all.push(line);
    open = !/^\s{0,3}#/.test(line) || code;
    if (fence) code = !code;
  }
  return all;
}

/**
 * Both texts in pieces. Those that are the same have the same id, and so have
 * two that stand in the same place between them: one became the other.
 */
export function toCompare(
  before: string,
  after: string,
): { before: Part[]; after: Part[] } {
  const [old, now] = [pieces(before), pieces(after)];
  const width = now.length + 1;
  const longest = new Uint32Array((old.length + 1) * width);
  const at = (i: number, j: number) => longest[i * width + j] ?? 0;
  for (let i = old.length - 1; i >= 0; i--) {
    for (let j = now.length - 1; j >= 0; j--) {
      longest[i * width + j] =
        old[i] === now[j]
          ? at(i + 1, j + 1) + 1
          : Math.max(at(i + 1, j), at(i, j + 1));
    }
  }
  const was: Part[] = [];
  const is: Part[] = [];
  let gone: string[] = [];
  let come: string[] = [];
  let id = 0;
  const pair = () => {
    for (let n = 0; n < Math.max(gone.length, come.length); n++) {
      id++;
      const [one, other] = [gone[n], come[n]];
      if (one !== undefined) was.push({ id: `p${id}`, text: one });
      if (other !== undefined) is.push({ id: `p${id}`, text: other });
    }
    gone = [];
    come = [];
  };
  let i = 0;
  let j = 0;
  while (i < old.length || j < now.length) {
    const [one, other] = [old[i], now[j]];
    if (one !== undefined && one === other) {
      pair();
      id++;
      was.push({ id: `p${id}`, text: one });
      is.push({ id: `p${id}`, text: one });
      i++;
      j++;
    } else if (
      one !== undefined &&
      (other === undefined || at(i + 1, j) >= at(i, j + 1))
    ) {
      gone.push(one);
      i++;
    } else if (other !== undefined) {
      come.push(other);
      j++;
    }
  }
  pair();
  return { before: was, after: is };
}
