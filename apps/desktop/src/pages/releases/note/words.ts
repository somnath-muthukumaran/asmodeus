// The release note as text, with its three headings.
import type { NoteKind, NoteLine, Release } from "@asmodeus/contracts";
import { dayOf } from "../../tickets/words.ts";

const headings: [NoteKind, string][] = [
  ["care", "Take care"],
  ["new", "New"],
  ["fixed", "Fixed"],
];

/** Only headings that have lines, in their order. */
export const sectionsOf = (lines: NoteLine[]) =>
  headings.flatMap(([kind, heading]) => {
    const own = lines.filter((line) => line.kind === kind);
    return own.length ? [{ kind, heading, lines: own }] : [];
  });

/** Under the name: when it is planned or went out, and of which app. */
export const whenOf = (release: Release, app: string | undefined, now: Date) =>
  [
    release.releasedAt
      ? `Released ${dayOf(release.releasedAt.slice(0, 10), now)}`
      : release.date && `Planned for ${dayOf(release.date, now)}`,
    app,
  ]
    .filter(Boolean)
    .join(" · ");

/** For the clipboard. It goes to people outside, so it names no ticket. */
export const textOf = (release: Release, lines: NoteLine[]) =>
  [
    release.name,
    ...sectionsOf(lines).map((section) =>
      [section.heading, ...section.lines.map((line) => `- ${line.text}`)].join(
        "\n",
      ),
    ),
  ].join("\n\n");
