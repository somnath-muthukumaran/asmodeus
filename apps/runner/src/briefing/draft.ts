// A document while an agent writes it. A section counts once the next one has
// begun: what is still being written could end in half a key.
import type { StageDraft } from "@asmodeus/contracts";
import { cover } from "../sandbox/secrets.ts";

interface Section {
  /** Empty for what stands before the first heading. */
  title: string;
  text: string;
}

const heading = /^##[ \t]+(.+?)[ \t#]*$/;

/** The sections of a document. A heading inside of a code block is none. */
export function sectionsOf(text: string): Section[] {
  const all: Section[] = [{ title: "", text: "" }];
  let fence: string | undefined;
  for (const line of text.split("\n")) {
    const mark = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (mark && !fence) fence = mark;
    else if (mark && fence && mark.startsWith(fence)) fence = undefined;
    const title = fence ? undefined : heading.exec(line)?.[1];
    if (title) all.push({ title, text: line });
    else {
      const last = all.at(-1) as Section;
      last.text += last.text || last.title ? `\n${line}` : line;
    }
  }
  return all
    .map((one) => ({ ...one, text: one.text.trim() }))
    .filter((one) => one.text);
}

const same = (a: string, b: string) =>
  a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * What was written before a stop, with what came after it. A section that was
 * written once more takes the place of the old one.
 */
export function joined(before: string | undefined, after: string): string {
  if (!before) return after;
  const all = sectionsOf(before);
  for (const one of sectionsOf(after)) {
    const old = all.findIndex((s) => same(s.title, one.title));
    if (old < 0) all.push(one);
    else all[old] = one;
  }
  return all.map((one) => one.text).join("\n\n");
}

/** The text of “content” in an answer that is not finished yet. */
function contentOf(said: string) {
  const start = [...said.matchAll(/^[ \t]*```json[ \t]*$/gm)].at(-1);
  if (!start) return undefined;
  const block = said.slice(start.index + start[0].length);
  const field = /^\s*\{\s*"content"\s*:\s*"/.exec(block);
  if (!field) return undefined;
  const rest = block.slice(field[0].length);
  const text = /^(?:[^"\\]|\\(?:u[\da-fA-F]{4}|[^u]))*/.exec(rest)?.[0] ?? "";
  try {
    return {
      text: JSON.parse(`"${text.replaceAll("\n", "\\n")}"`) as string,
      closed: rest[text.length] === '"',
    };
  } catch {
    return undefined;
  }
}

/** The server takes no more. A document is far shorter. */
const longest = 200_000;

/** What people can read of a document that is being written. */
export function draftOf(said: string, before?: string): StageDraft | undefined {
  const draft = readable(said, before);
  return draft && draft.text.length <= longest ? draft : undefined;
}

function readable(said: string, before?: string): StageDraft | undefined {
  const content = contentOf(said);
  if (!content) return undefined;
  if (content.closed) return { text: cover(joined(before, content.text)) };
  // The last line may be half a heading.
  const whole = content.text.slice(0, content.text.lastIndexOf("\n") + 1);
  const all = sectionsOf(whole);
  const last = all.pop();
  if (!last) return undefined;
  const text = cover(joined(before, all.map((one) => one.text).join("\n\n")));
  return {
    text,
    ...(last.title ? { section: cover(last.title).slice(0, 300) } : {}),
  };
}
