// What an agent says after it has read a message.
import type { SortedWish } from "./types.ts";

const kinds: SortedWish["kind"][] = [
  "question",
  "quick_fix",
  "exact",
  "batch",
  "clear_change",
  "idea",
];
const risks: SortedWish["risks"] = [
  "money",
  "sign_in",
  "personal_data",
  "migration",
  "breaks_agreement",
];
const most = 10;
const longest = 1000;

type Read = { wishes: SortedWish[] } | { wrong: string };

/** The wishes of an answer, or what is wrong with it. */
export function check(answer: string): Read {
  let found: unknown;
  try {
    found = JSON.parse(
      answer.slice(answer.indexOf("{"), answer.lastIndexOf("}") + 1),
    );
  } catch {
    return { wrong: "It is not JSON." };
  }
  const list = (found as { wishes?: unknown } | null)?.wishes;
  if (!Array.isArray(list) || !list.length)
    return { wrong: "“wishes” has to be a list with at least one entry." };
  if (list.length > most) return { wrong: `At most ${most} wishes.` };
  const wishes: SortedWish[] = [];
  for (const one of list) {
    const wish = (one ?? {}) as Record<string, unknown>;
    const { kind, understood, sure, question, urgent, agents } = wish;
    if (!kinds.includes(kind as SortedWish["kind"]))
      return { wrong: `“kind” has to be one of: ${kinds.join(", ")}.` };
    if (typeof understood !== "string" || !understood.trim())
      return { wrong: "“understood” has to be a text." };
    if (
      !Array.isArray(wish.risks) ||
      !wish.risks.every((risk) => risks.includes(risk))
    )
      return { wrong: `“risks” has to be a list of: ${risks.join(", ")}.` };
    if (typeof sure !== "boolean")
      return { wrong: "“sure” has to be true or false." };
    if (question !== undefined && typeof question !== "string")
      return { wrong: "“question” has to be a text." };
    if (urgent !== undefined && typeof urgent !== "boolean")
      return { wrong: "“urgent” has to be true or false." };
    // A name that does not fit costs nothing: the usual agent does the work.
    const chosen = Array.isArray(agents)
      ? agents.filter((one) => typeof one === "string").slice(0, 6)
      : [];
    wishes.push({
      kind: kind as SortedWish["kind"],
      understood: understood.slice(0, longest),
      risks: [...new Set(wish.risks as SortedWish["risks"])],
      sure,
      ...(question ? { question: question.slice(0, longest) } : {}),
      urgent: urgent ?? false,
      ...(chosen.length ? { agents: chosen } : {}),
    });
  }
  return { wishes };
}

/** The wishes of an answer, or nothing when it cannot be read. */
export function read(answer: string): SortedWish[] | undefined {
  const found = check(answer);
  return "wishes" in found ? found.wishes : undefined;
}
