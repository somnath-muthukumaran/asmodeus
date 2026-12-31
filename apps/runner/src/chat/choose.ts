// What the Planner suggests for a new product, checked, and with what this
// computer lacks for it.
import type { ProductSuggestion } from "@asmodeus/contracts";
import { type Computer, readComputer } from "../computer.ts";
import {
  cannotCheck,
  missingFor,
  starterNeeds,
  starterTechnology,
} from "../connect/needs.ts";

type Suggested = Omit<ProductSuggestion, "missing" | "cannot">;

const mostQuestions = 2;
const kinds = { opens: "opens", command: "command", other: "tests_only" };

/** Questions, a suggestion, or what is wrong with the answer. */
export function choose(
  answer: string,
  askedBefore: boolean,
): { questions: string[] } | Suggested | { wrong: string } {
  let found: Record<string, unknown> | null;
  try {
    found = JSON.parse(
      answer.slice(answer.indexOf("{"), answer.lastIndexOf("}") + 1),
    );
  } catch {
    return { wrong: "It is not JSON." };
  }
  if (!found || typeof found !== "object") return { wrong: "It is not JSON." };
  if (found.questions !== undefined) {
    const questions = found.questions;
    if (askedBefore)
      return { wrong: "You have asked before. Suggest something now." };
    if (
      !Array.isArray(questions) ||
      !questions.length ||
      questions.length > mostQuestions ||
      questions.some((one) => typeof one !== "string" || !one.trim())
    )
      return { wrong: `“questions” has to be 1 or ${mostQuestions} texts.` };
    return { questions: questions.map((one: string) => one.trim()) };
  }
  const words: Record<string, string> = {};
  const longest = { name: 80, understood: 1000, technology: 200, why: 500 };
  for (const [name, most] of Object.entries(longest)) {
    const value = found[name];
    if (typeof value !== "string" || !value.trim())
      return { wrong: `“${name}” has to be a text.` };
    if (value.trim().length > most)
      return { wrong: `“${name}” is longer than ${most} signs.` };
    words[name] = value.trim();
  }
  const { named, starter, kind, needs } = found;
  if (typeof named !== "boolean" || typeof starter !== "boolean")
    return { wrong: "“named” and “starter” have to be true or false." };
  if (typeof kind !== "string" || !Object.hasOwn(kinds, kind))
    return { wrong: `“kind” has to be one of: ${Object.keys(kinds)}.` };
  if (!Array.isArray(needs) || needs.some((one) => typeof one !== "string"))
    return { wrong: "“needs” has to be a list of texts." };
  const suggested = {
    ...(words as Pick<Suggested, "name" | "understood" | "technology" | "why">),
    named,
    starter,
  };
  if (!starter)
    return {
      ...suggested,
      kind: kinds[kind as keyof typeof kinds] as Suggested["kind"],
      needs: needs.slice(0, 20).map((one: string) => one.trim().slice(0, 80)),
    };
  if (!/next/i.test(suggested.technology))
    return {
      wrong: `“starter” is only true for ${starterTechnology}. With another technology it is false.`,
    };
  return {
    ...suggested,
    technology: starterTechnology,
    kind: "opens",
    needs: starterNeeds,
  };
}

/** Adds what this computer lacks, so that the person knows it before the yes. */
export async function onThisComputer(
  one: Suggested,
  env: NodeJS.ProcessEnv,
  computer?: Computer,
): Promise<ProductSuggestion> {
  if (one.kind === "tests_only")
    return {
      ...one,
      missing: [],
      cannot: `This computer cannot show or run “${one.technology}” for you here. Choose something that opens in the browser or runs in the terminal.`,
    };
  const unknown = cannotCheck(one.needs);
  if (unknown.length)
    return {
      ...one,
      missing: [],
      cannot: `This computer cannot build or run it here, because it needs ${unknown.join(" and ")}. Choose another technology.`,
    };
  const here = computer ?? (await readComputer(env));
  return { ...one, missing: await missingFor(one, here, env) };
}
