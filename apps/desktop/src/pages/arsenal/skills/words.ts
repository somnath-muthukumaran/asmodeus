// Skills in words.
import {
  type Me,
  may,
  type SkillLine,
  type TeamAgent,
} from "@asmodeus/contracts";
import type { Tone } from "@asmodeus/ui";

export const emptySkill =
  "# What it is for\n\n# Always\n- \n\n# Never\n- \n\n# Show at the end\n- ";

export const sourceName = (source: SkillLine["source"]) =>
  source === "built_in" ? "Built in" : "This app";

/** Only what is not usual is said in the list. */
export function stateFlag(line: Pick<SkillLine, "state">) {
  const flags: Partial<Record<SkillLine["state"], [Tone, string]>> = {
    draft: ["neutral", "Draft"],
    off: ["neutral", "Off"],
    in_use: ["good", "In use"],
  };
  const [tone, word] = flags[line.state] ?? ["warn", "Waits for a reader"];
  return { tone, word };
}

/** Nothing is said before enough work has ended. */
export const rightFirst = (line: SkillLine) =>
  line.rightFirst === undefined
    ? line.uses
      ? `Used in ${line.uses} ${line.uses === 1 ? "piece" : "pieces"} of work in the last 30 days. How often it was right first time shows after 10 that have ended.`
      : "Not used in the last 30 days."
    : `Right first time in ${line.rightFirst}% of ${line.finished} pieces of work in the last 30 days.`;

export const agentNames = (keys: string[], team: TeamAgent[]) =>
  keys.map((key) => team.find((one) => one.key === key)?.name ?? key);

export const listed = (names: string[]) =>
  names.length < 2
    ? names.join()
    : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

export const mayChange = (me: Me) => may(me, "skills", "edit");

/** One task on each line, as people write them. */
export const toSamples = (text: string) =>
  text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

export type Filter = { find: string; source: string; sort: string };
export function filtered(all: SkillLine[], { find, source, sort }: Filter) {
  const words = find.trim().toLowerCase();
  const found = all.filter(
    (one) =>
      (source === "all" || one.source === source) &&
      `${one.name} ${one.about} ${one.when}`.toLowerCase().includes(words),
  );
  // Those without a number come last, by name.
  return sort === "lowest"
    ? found.toSorted((a, b) => (a.rightFirst ?? 101) - (b.rightFirst ?? 101))
    : found;
}
