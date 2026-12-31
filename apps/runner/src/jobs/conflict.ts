// Says what kind a conflict is, from the text alone. Only what has nothing to
// decide about may be settled without asking a person, so in doubt it is about
// the meaning.
import type { ConflictKind } from "@asmodeus/contracts";

/** The lines of one place that both changed. */
interface Place {
  ticket: string[];
  before: string[];
  main: string[];
}

const marks = {
  start: /^<{7}(?: |\r?$)/,
  before: /^\|{7}(?: |\r?$)/,
  middle: /^={7}\r?$/,
  end: /^>{7}(?: |\r?$)/,
};

/** Whether a text still has the marks of a place that is not settled. */
export const isMarked = (text: string) =>
  text.split("\n").some((line) => marks.start.test(line)) ||
  text.split("\n").some((line) => marks.end.test(line));

/** The places with marks, or nothing when the marks cannot be read for sure. */
export function placesOf(text: string): Place[] | undefined {
  const places: Place[] = [];
  let now: Place | undefined;
  let part: keyof Place = "ticket";
  for (const line of text.split("\n")) {
    if (marks.start.test(line)) {
      if (now) return undefined;
      now = { ticket: [], before: [], main: [] };
      part = "ticket";
    } else if (now && part === "ticket" && marks.before.test(line))
      part = "before";
    else if (now && part === "before" && marks.middle.test(line)) part = "main";
    else if (now && part === "main" && marks.end.test(line)) {
      places.push(now);
      now = undefined;
    } else now?.[part].push(line);
  }
  return now ? undefined : places;
}

const lockfiles =
  /(^|\/)(package-lock\.json|npm-shrinkwrap\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lock|Cargo\.lock|go\.sum|poetry\.lock|uv\.lock|Pipfile\.lock|Gemfile\.lock|composer\.lock)$/;
const isScript = /\.[cm]?[jt]sx?$/;

/** Only where spaces say nothing about what the code does. */
const freeSpaces = /\.([cm]?[jt]sx?|jsonc?|go|rs|java|cs)$/;

/**
 * The words of a text without what only shapes it. Texts in quotes and notes
 * stay as they are, and a line break that may end a statement counts.
 */
function words(path: string, lines: string[]) {
  const text = lines.join("\n");
  // Over several lines, or with a pattern in it, nobody can tell what is inside.
  if (/`|\/\*|\*\/|"""|\\$|^\s*#/m.test(text)) return undefined;
  const parts = text.match(
    /"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|\/\/[^\n]*|[\p{L}\p{N}_$]+|\n|[-+*/%&|=<>!?^~.:]+|[^\s]/gu,
  );
  // A pattern between slashes may hold spaces that count, and a lone quote
  // belongs to something else.
  if (parts?.some((one) => /^(?!["']|\/\/).*\/|^["']$/.test(one)))
    return undefined;
  const found: string[] = [];
  for (const part of parts ?? []) {
    if (part !== "\n") {
      found.push(part.startsWith("//") ? part.trimEnd() : part);
      continue;
    }
    const last = found.at(-1);
    if (last !== undefined && last !== "\n") found.push("\n");
  }
  while (found.at(-1) === "\n") found.pop();
  // A line may be broken inside brackets and after a comma. JSON has no other
  // use for a line break at all.
  const free = /\.jsonc?$/.test(path);
  const open = /^[([{,]$/;
  return found
    .filter((one, i) => {
      if (one !== "\n") return true;
      const before = found[i - 1] as string;
      const after = found[i + 1] ?? "";
      if (before.startsWith("//")) return true;
      return !free && !open.test(before) && !/^[)\]}]$/.test(after);
    })
    .join(" ");
}

function isFormat(path: string, { ticket, before, main }: Place) {
  if (!freeSpaces.test(path)) return false;
  const [a, b, c] = [ticket, before, main].map((one) => words(path, one));
  if (a === undefined || b === undefined || c === undefined) return false;
  return a === b || b === c || a === c;
}

/** What a line brings in, by the name it gets: `name` to where it is from. */
function brings(path: string, line: string): [string, string][] | undefined {
  const text = line.trim();
  const named = (list: string, from: string) =>
    list
      .split(",")
      .map((one) => one.trim())
      .filter(Boolean)
      .map((one): [string, string] => {
        const [name, as] = one.replace(/^type\s+/, "").split(/\s+as\s+/);
        return [as ?? (name as string), `${from}#${name}`];
      });
  if (isScript.test(path)) {
    const found =
      /^import\s+(?:type\s+)?(?:([\w$]+)\s*,?\s*)?(?:\{([^{}]*)\}|\*\s+as\s+([\w$]+))?\s*from\s*(["'])([^"']+)\4\s*;?$/.exec(
        text,
      );
    if (!found || (!found[1] && found[2] === undefined && !found[3]))
      return undefined;
    const from = found[5] as string;
    return [
      ...(found[1] ? [[found[1], `${from}#default`] as [string, string]] : []),
      ...named(found[2] ?? "", from),
      ...(found[3] ? [[found[3], `${from}#*`] as [string, string]] : []),
    ];
  }
  if (/\.pyi?$/.test(path)) {
    const from = /^from\s+([\w.]+)\s+import\s+([\w\s,]+)$/.exec(text);
    if (from) return named(from[2] as string, from[1] as string);
    const plain = /^import\s+([\w.\s,]+)$/.exec(text);
    return plain ? named(plain[1] as string, "") : undefined;
  }
  if (/\.go$/.test(path)) {
    const found = /^(?:import\s+)?(?:([\w.]+)\s+)?"([\w./~-]+)"$/.exec(text);
    if (!found || found[1] === "_" || found[1] === ".") return undefined;
    const from = found[2] as string;
    return [[found[1] ?? (from.split("/").at(-1) as string), from]];
  }
  if (/\.(java|kt|kts|scala)$/.test(path)) {
    const found = /^import\s+(static\s+)?([\w.]+\.(\w+))\s*;?$/.exec(text);
    return found ? [[found[3] as string, found[2] as string]] : undefined;
  }
  if (/\.rs$/.test(path)) {
    const found = /^use\s+([\w:]+::(\w+))\s*;$/.exec(text);
    return found ? [[found[2] as string, found[1] as string]] : undefined;
  }
  return undefined;
}

/** Both only brought something in, and no name means two things. */
function isImports(path: string, { ticket, before, main }: Place) {
  const all = new Map<string, string>();
  for (const lines of [before, ticket, main])
    for (const line of lines) {
      if (!line.trim()) continue;
      const found = brings(path, line);
      if (!found) return false;
      for (const [name, from] of found) {
        if ((all.get(name) ?? from) !== from) return false;
        all.set(name, from);
      }
    }
  return all.size > 0;
}

/** What kind the conflict of a file is, from its text with conflict marks. */
export function kindOf(path: string, marked: string | undefined): ConflictKind {
  if (lockfiles.test(path)) return "lockfile";
  const places = marked === undefined ? undefined : placesOf(marked);
  if (!places?.length) return "meaning";
  if (places.every((one) => isImports(path, one))) return "imports";
  if (places.every((one) => isFormat(path, one) || isImports(path, one)))
    return "format";
  return "meaning";
}
