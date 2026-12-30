// Made-up answers, to try the app without a coding tool. Never released.
import { setTimeout as sleep } from "node:timers/promises";
import type { ToolHere } from "@asmodeus/contracts";
import { type Think, tookTooLong } from "../src/chat/answers.ts";
import type { SortedWish } from "../src/chat/types.ts";

export const madeUpTool: ToolHere = {
  tool: "made-up",
  ready: true,
  usedUp: false,
  models: { small: "made-up", standard: "made-up" },
};

export const madeUpAnswer =
  "This is a made-up answer of the sample. No coding tool has read your code. With a real tool, the answer to your question would stand here.";

const asks =
  /^(what|why|how|when|where|who|which|can|could|is|are|does|do|did|will|would|should)\b/i;
const isQuestion = (text: string) => text.endsWith("?") || asks.test(text);
const words = (text: string) => text.split(/\s+/).filter(Boolean).length;

/** Several wishes only when at least two parts are long enough to be one. */
function split(text: string): string[] {
  const parts = text
    .split(/\.\s+|;|,?\s+and also\s+|,?\s+also\s+/i)
    .map((part) => part.trim())
    .filter((part) => words(part) > 2);
  if (parts.length < 2 || parts.some(isQuestion)) return [text];
  return parts.slice(0, 10);
}

function wish(text: string): SortedWish {
  const sentence = text.replace(/\.+$/, "").trim() || text;
  const understood = (sentence.charAt(0).toUpperCase() + sentence.slice(1))
    .slice(0, 80)
    .trimEnd();
  const urgent = /\b(urgent|asap|is down|at once)\b/i.test(text);
  const of = (
    kind: SortedWish["kind"],
    risks: SortedWish["risks"] = [],
  ): SortedWish => ({ kind, understood, risks, sure: true, urgent });
  if (isQuestion(text)) return of("question");
  if (/\b(everywhere|in all places)\b/i.test(text)) return of("exact");
  if (/\b(typo|wrong|broken|error|bug|spelled)s?\b|does not work/i.test(text))
    return of("quick_fix");
  if (/\bchange/i.test(text)) {
    if (/\b(price|tax|vat|amount)s?\b/i.test(text))
      return of("clear_change", ["money"]);
    if (/\b(sign[- ]?in|log[- ]?in|password|session)s?\b/i.test(text))
      return of("clear_change", ["sign_in"]);
  }
  if (/\b(filter|column|button|screen|page)s?\b/i.test(text))
    return of("clear_change");
  if (/\b(maybe|somehow)\b|it should work better/i.test(text))
    return {
      ...of("idea"),
      sure: false,
      question: "What should be different when it is done?",
    };
  return of("idea");
}

export const wishesOf = (text: string): SortedWish[] =>
  split(text.trim()).map(wish);

export function createMadeUp(delay = 1200): Think {
  return async (work, signal) => {
    try {
      await sleep(delay, undefined, { signal });
    } catch {
      return { failed: tookTooLong, usage: [] };
    }
    return work.step === "reading"
      ? { wishes: wishesOf(work.text), usage: [] }
      : { text: madeUpAnswer, usage: [] };
  };
}
