// The lines of a release note as an agent worded them, checked against the
// tickets of the release.
import type { NoteTicket, WordedLine } from "@asmodeus/contracts";

const kinds: WordedLine["kind"][] = ["care", "new", "fixed"];
const longest = 500;

/** The tickets as an agent reads them. */
export const toRead = (tickets: NoteTicket[]) =>
  JSON.stringify(tickets, null, 2);

/** One line for each ticket and none for anything else, or what is wrong. */
export function word(
  answer: string,
  tickets: NoteTicket[],
): { lines: WordedLine[] } | { wrong: string } {
  let given: unknown;
  try {
    given = JSON.parse(
      answer.slice(answer.indexOf("{"), answer.lastIndexOf("}") + 1),
    )?.lines;
  } catch {
    return { wrong: "It is not JSON." };
  }
  if (!Array.isArray(given)) return { wrong: "“lines” has to be a list." };
  const lines = new Map<string, WordedLine>();
  for (const one of given) {
    const { number, kind, text } = (one ?? {}) as Partial<WordedLine>;
    if (
      typeof number !== "string" ||
      !tickets.some((ticket) => ticket.number === number)
    )
      return { wrong: "“number” has to be the number of one of the tickets." };
    if (lines.has(number)) return { wrong: `${number} has two lines.` };
    if (!kind || !kinds.includes(kind))
      return { wrong: `“kind” has to be one of: ${kinds.join(", ")}.` };
    if (typeof text !== "string" || !text.trim())
      return { wrong: "“text” has to be a text." };
    if (text.trim().length > longest)
      return { wrong: `“text” is longer than ${longest} signs.` };
    lines.set(number, { number, kind, text: text.trim() });
  }
  const without = tickets.find((ticket) => !lines.has(ticket.number));
  if (without) return { wrong: `${without.number} has no line.` };
  return { lines: [...lines.values()] };
}
