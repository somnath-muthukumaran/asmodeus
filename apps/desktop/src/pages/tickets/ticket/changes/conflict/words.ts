// What a conflict is called, and the result that a person puts together of it.
import type { ConflictFile } from "@asmodeus/contracts";
import type { ChangeFold, ChangeLine } from "@asmodeus/ui";

/** Where both versions are shown. With a path it begins with that file. */
export const conflictPage = (number: string, path = "") =>
  `/tickets/${number}?${new URLSearchParams({ tab: "changes", conflict: path || "1" })}`;

export type Side = "both" | "ticket" | "main";

/** What a person made of a file: a side at every place, or a text of their own. */
export type Draft = { side: Side; text?: string };

export const start: Draft = { side: "both" };

const mark = /^(<{7}|\|{7}|={7}|>{7})(?: .*)?\r?$/;

/** The file with one side, or both one after the other, at each marked place. */
export function joined(merged: string, side: Side): string {
  let at: "outside" | "ticket" | "base" | "main" = "outside";
  return merged
    .split("\n")
    .filter((line) => {
      const sign = mark.exec(line)?.[1]?.[0];
      // The other signs only count inside a place: a heading can be underlined.
      if (sign === "<" && at === "outside") at = "ticket";
      else if (sign === "|" && at === "ticket") at = "base";
      else if (sign === "=" && (at === "ticket" || at === "base")) at = "main";
      else if (sign === ">" && at === "main") at = "outside";
      else
        return (
          at === "outside" || (at !== "base" && [at, "both"].includes(side))
        );
      return false;
    })
    .join("\n");
}

export const isMarked = (text: string) =>
  text.split("\n").some((line) => /^(<{7}|>{7}) /.test(line));

export const textOf = (file: ConflictFile, draft: Draft = start) =>
  draft.text ?? joined(file.merged ?? "", draft.side);

/** Lines around a difference that are not folded. */
const near = 3;

/** One version, with the lines that the other does not have marked. */
export function sideOf(
  own: string,
  other: string,
): (ChangeLine | ChangeFold)[] {
  const there = new Set(other.split("\n"));
  const lines = own.replace(/\n$/, "").split("\n");
  const differs = lines.map((line) => !there.has(line));
  const shown = new Set(
    differs.flatMap((is, at) =>
      is ? Array.from({ length: 2 * near + 1 }, (_, i) => at - near + i) : [],
    ),
  );
  const all: (ChangeLine | ChangeFold)[] = [];
  let hidden: ChangeLine[] = [];
  const close = () => {
    // A fold of a line or two takes more room than the lines.
    if (hidden.length > near) all.push({ kind: "fold", lines: hidden });
    else all.push(...hidden);
    hidden = [];
  };
  for (const [at, text] of lines.entries()) {
    const line: ChangeLine = {
      kind: differs[at] ? "added" : "same",
      text,
      after: at + 1,
    };
    if (shown.size && !shown.has(at)) hidden.push(line);
    else {
      close();
      all.push(line);
    }
  }
  close();
  return all;
}
