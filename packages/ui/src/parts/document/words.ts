// Finds words in formatted text and compares two texts word by word. It works on
// the text that is shown, so marks of Markdown never appear.

export type Part = { id: string; text: string };

export type Same = { kind: "same" | "added" | "removed"; words: string[] };

/** Longer texts are shown as replaced instead of searched for hours. */
const most = 4_000_000;

/** What two lists of words have in common, in order, and what differs. */
export function compareWords(before: string[], after: string[]): Same[] {
  const found: Same[] = [];
  const add = (kind: Same["kind"], words: string[]) => {
    if (words.length === 0) return;
    const last = found.at(-1);
    if (last?.kind === kind) last.words.push(...words);
    else found.push({ kind, words: [...words] });
  };
  let from = 0;
  while (from < before.length && before[from] === after[from]) from++;
  let end = 0;
  while (
    end < Math.min(before.length, after.length) - from &&
    before[before.length - 1 - end] === after[after.length - 1 - end]
  )
    end++;
  const old = before.slice(from, before.length - end);
  const now = after.slice(from, after.length - end);
  add("same", before.slice(0, from));
  if (old.length * now.length > most) {
    add("removed", old);
    add("added", now);
  } else {
    const width = now.length + 1;
    const longest = new Uint32Array((old.length + 1) * width);
    const at = (i: number, j: number) => longest[i * width + j] as number;
    for (let i = old.length - 1; i >= 0; i--)
      for (let j = now.length - 1; j >= 0; j--)
        longest[i * width + j] =
          old[i] === now[j]
            ? at(i + 1, j + 1) + 1
            : Math.max(at(i + 1, j), at(i, j + 1));
    let i = 0;
    let j = 0;
    while (i < old.length || j < now.length) {
      if (i < old.length && j < now.length && old[i] === now[j]) {
        add("same", [old[i] as string]);
        i++;
        j++;
      } else if (
        i < old.length &&
        (j === now.length || at(i + 1, j) >= at(i, j + 1))
      )
        add("removed", [old[i++] as string]);
      else add("added", [now[j++] as string]);
    }
  }
  add("same", before.slice(before.length - end));
  return found;
}

export type ComparedPart = {
  id: string;
  kind: "same" | "changed" | "added" | "removed";
  before?: string;
  after?: string;
};

/** Both versions in the order of the new one. What is gone stands where it was. */
export function compareParts(before: Part[], after: Part[]): ComparedPart[] {
  const now = new Set(after.map((one) => one.id));
  const old = new Map(before.map((one) => [one.id, one.text]));
  const gone = new Map<string, ComparedPart[]>();
  let last = "";
  for (const one of before) {
    if (now.has(one.id)) last = one.id;
    else
      gone.set(last, [
        ...(gone.get(last) ?? []),
        { id: one.id, kind: "removed", before: one.text },
      ]);
  }
  return [
    ...(gone.get("") ?? []),
    ...after.flatMap(({ id, text }): ComparedPart[] => {
      const was = old.get(id);
      const kind =
        was === undefined ? "added" : was === text ? "same" : "changed";
      return [
        {
          id,
          kind,
          after: text,
          ...(was === undefined ? {} : { before: was }),
        },
        ...(gone.get(id) ?? []),
      ];
    }),
  ];
}

/** The words of a Markdown text without its marks. */
export const plainWords = (text: string) =>
  text
    .replace(/^[ \t]*(```|~~~).*$/gm, "")
    .replace(/^[ \t]*\|?[ \t:|-]*-{3}[ \t:|-]*$/gm, "")
    .replace(
      /^[ \t]*(#{1,6}[ \t]+|>[ \t]?|[-*+][ \t]+(\[[ xX]\][ \t]+)?)/gm,
      "",
    )
    .replace(/^[ \t]*\d+[.)][ \t]+/gm, "")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[*`~|]|\b_|_\b/g, (mark) => (mark === "|" ? " " : ""))
    .split(/\s+/)
    .filter(Boolean);

type Node = {
  type: string;
  tagName?: string;
  value?: string;
  properties?: Record<string, unknown>;
  children?: Node[];
};

/** Puts other nodes in the place of each piece of text. */
function eachText(node: Node, change: (text: string) => Node[]) {
  node.children = (node.children ?? []).flatMap((child) => {
    if (child.type === "text") return change(child.value ?? "");
    eachText(child, change);
    return [child];
  });
}

const text = (value: string): Node => ({ type: "text", value });
const element = (
  tagName: string,
  value: string,
  properties: Record<string, unknown> = {},
): Node => ({ type: "element", tagName, properties, children: [text(value)] });

export type MarkedWords = {
  id: string;
  words: string;
  /** What stands in front of it, when the same words are there twice. */
  before?: string | undefined;
};

/** Where words stand in a text, whatever the spaces between them. */
export function findWords(all: string, wanted: Omit<MarkedWords, "id">) {
  const pattern = (words: string) =>
    words
      .trim()
      .split(/\s+/)
      .map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
      .join("\\s+");
  if (!wanted.words.trim()) return undefined;
  const places = [...all.matchAll(new RegExp(pattern(wanted.words), "g"))];
  const before = wanted.before?.trim();
  const fits = before ? new RegExp(`${pattern(before)}\\s*$`) : undefined;
  const one =
    places.find((place) => fits?.test(all.slice(0, place.index))) ?? places[0];
  return one && { start: one.index, end: one.index + one[0].length };
}

/** A plugin that marks words, for example those with a comment. */
export function markWords(marks: MarkedWords[]) {
  return (tree: unknown) => {
    let all = "";
    eachText(tree as Node, (value) => {
      all += value;
      return [text(value)];
    });
    const places = marks
      .flatMap((mark) => {
        const place = findWords(all, mark);
        return place ? [{ ...place, id: mark.id }] : [];
      })
      .sort((a, b) => a.start - b.start);
    let from = 0;
    eachText(tree as Node, (value) => {
      const start = from;
      from += value.length;
      const made: Node[] = [];
      let at = 0;
      for (const place of places) {
        const a = Math.max(place.start - start, at);
        const b = Math.min(place.end - start, value.length);
        if (a >= b) continue;
        if (a > at) made.push(text(value.slice(at, a)));
        made.push(
          element("mark", value.slice(a, b), { "data-words": place.id }),
        );
        at = b;
      }
      if (at < value.length) made.push(text(value.slice(at)));
      return made;
    });
  };
}

/** A plugin that shows which words are new and which are gone. */
export function showChanges(before: string) {
  return (tree: unknown) => {
    const now: string[] = [];
    let pieces = 0;
    eachText(tree as Node, (value) => {
      const words = value.split(/\s+/).filter(Boolean);
      now.push(...words);
      if (words.length) pieces++;
      return [text(value)];
    });
    const steps = compareWords(plainWords(before), now);
    const isNew: boolean[] = [];
    const gone = new Map<number, string>();
    for (const { kind, words } of steps) {
      if (kind === "removed") gone.set(isNew.length, words.join(" "));
      else isNew.push(...words.map(() => kind === "added"));
    }
    let at = 0;
    let piece = 0;
    eachText(tree as Node, (value) => {
      const made: Node[] = [];
      const put = (tag: string | undefined, words: string) => {
        const last = made.at(-1);
        const same = tag ? last?.tagName === tag : last?.type === "text";
        const into = tag ? last?.children?.[0] : last;
        if (same && into) into.value += words;
        else made.push(tag ? element(tag, words) : text(words));
      };
      const parts = value.split(/(\s+)/).filter(Boolean);
      if (!parts.some((one) => one.trim())) return [text(value)];
      piece++;
      parts.forEach((one, i) => {
        if (!one.trim()) {
          const between =
            i > 0 && i < parts.length - 1 && isNew[at - 1] && isNew[at];
          put(between && !gone.has(at) ? "ins" : undefined, one);
          return;
        }
        const old = gone.get(at);
        if (old) {
          put("del", old);
          put(undefined, " ");
        }
        put(isNew[at] ? "ins" : undefined, one);
        at++;
      });
      const rest = piece === pieces ? gone.get(at) : undefined;
      if (rest) {
        put(undefined, " ");
        put("del", rest);
      }
      return made;
    });
  };
}
