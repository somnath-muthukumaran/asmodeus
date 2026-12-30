// The text of a document as sections and rows. Only what a person changed is
// written again, everything else stays as it was, letter for letter.
import type { DocumentPart } from "@asmodeus/contracts";

export type Section = {
  /** The id of its heading. It stays when the text around it changes. */
  id: string;
  /** Empty for what stands in front of the first heading. */
  name: string;
  body: DocumentPart[];
};

export type Row = {
  /** Left out for a new one. */
  id?: string;
  kind: "point" | "line" | "text";
  /** The number of a point. It never changes and is never used again. */
  number?: number;
  text: string;
};

const heading = /^ {0,3}(#{1,6})\s+(.*?)\s*#*\s*$/;
const marker = /^( {0,3})(?:([-*+])|(\d{1,9})[.)])\s+/;

/** A line of Markdown without its marks, for a name or a note. */
export const plainLine = (text: string) =>
  text
    .replace(marker, "")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[*`]|\b_|_\b/g, "")
    .replace(/\s+/g, " ")
    .trim();

export function sectionsOf(parts: DocumentPart[]): Section[] {
  const level = (part: DocumentPart) => heading.exec(part.text)?.[1]?.length;
  // The title of the document has no section of its own.
  const levels = parts.flatMap((part) => level(part) ?? []);
  const top = levels.filter((one) => one === 1).length > 1 ? 1 : 2;
  const own = levels.includes(top) ? top : Math.min(...levels);
  const found: Section[] = [{ id: "", name: "", body: [] }];
  for (const part of parts) {
    const at = level(part);
    if (at !== undefined && at === own) {
      found.push({
        id: part.id,
        name: plainLine(heading.exec(part.text)?.[2] ?? ""),
        body: [],
      });
    } else if (!(at !== undefined && at < own)) found.at(-1)?.body.push(part);
  }
  return found.filter((one) => one.name || one.body.length > 0);
}

export const numberOf = (part: DocumentPart) => {
  const number = marker.exec(part.text)?.[3];
  return number === undefined ? undefined : Number(number);
};

export const rowsOf = (section: Section): Row[] =>
  section.body.map(({ id, text }) => {
    const found = marker.exec(text);
    const number = found?.[3];
    return {
      id,
      kind: !found ? "text" : number === undefined ? "line" : "point",
      ...(number !== undefined && { number: Number(number) }),
      text: found ? text.slice(found[0].length) : text,
    };
  });

function written({ kind, number, text }: Row) {
  const words = text.trim();
  if (kind === "text") return words;
  const mark = kind === "point" ? `${number}. ` : "- ";
  const space = " ".repeat(mark.length);
  // What belongs to an item is further in than its mark.
  const [first = "", ...rest] = words.split("\n");
  return [
    mark + first,
    ...rest.map((line) =>
      !line.trim() || /^\s{2}/.test(line) ? line : space + line,
    ),
  ].join("\n");
}

const together = (rows: Row[]) =>
  rows
    .filter((row) => row.text.trim())
    .map((row, at, all) => {
      const before = all[at - 1];
      const listed = row.kind !== "text" && before?.kind === row.kind;
      return (before ? (listed ? "\n" : "\n\n") : "") + written(row);
    })
    .join("");

/** The whole text with other rows in one section. */
export function withRows(
  content: string,
  parts: DocumentPart[],
  section: Section,
  rows: Row[],
) {
  let from = 0;
  const places = new Map<string, { start: number; end: number }>();
  for (const part of parts) {
    const start = content.indexOf(part.text, from);
    if (start < 0) return undefined;
    from = start + part.text.length;
    places.set(part.id, { start, end: from });
  }
  const text = together(rows);
  const first = places.get(section.body[0]?.id ?? "");
  const last = places.get(section.body.at(-1)?.id ?? "");
  if (first && last) {
    return content.slice(0, first.start) + text + content.slice(last.end);
  }
  const head = places.get(section.id);
  if (!head) return undefined;
  return `${content.slice(0, head.end)}\n\n${text}${content.slice(head.end)}`;
}

/** A row like the last one, with a number that was never used. */
export function newRow(rows: Row[], lastPoint: number): Row {
  const kind = rows.at(-1)?.kind ?? "text";
  if (kind !== "point") return { kind, text: "" };
  const used = rows.flatMap((row) => row.number ?? []);
  return { kind, number: Math.max(lastPoint, ...used) + 1, text: "" };
}

export function moved(rows: Row[], from: number, to: number) {
  const next = [...rows];
  const [row] = next.splice(from, 1);
  if (row) next.splice(to, 0, row);
  return next;
}
