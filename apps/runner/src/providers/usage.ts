// Turns the numbers of the tools into one kind of record.
import type { ModelSize, ToolKey, Usage } from "./types.ts";

/** The numbers as they arrive. */
export interface Counts {
  inputTokens?: number;
  cachedInputTokens?: number;
  outputTokens?: number;
  totalCostUsd?: number;
  contextWindowUsedTokens?: number;
  contextWindowMaxTokens?: number;
}

export interface Meter {
  /** Numbers that arrive while a turn runs. */
  update(counts: Counts): void;
  /** Numbers that come with the end of a turn. */
  turnEnd(counts: Counts): void;
  /** The tool was started on the task. From here on it has cost something. */
  started(): void;
  /** Another model goes on in the same chat. What comes now is its own. */
  change(model: string): void;
  result(): Usage | undefined;
}

export function createMeter(asked: {
  tool: ToolKey;
  model: string;
  size: ModelSize;
  coveredByPlan: boolean;
}): Meter {
  const { tool } = asked;
  const total = { input: 0, output: 0 };
  let cacheRead: number | undefined;
  let usd = 0;
  let known = false;
  let seen = "";
  let ran = false;
  let { model } = asked;
  // The sums of the chat when this model began.
  let before = { input: 0, output: 0, cacheRead: 0, usd: 0 };

  const add = (counts: Counts) => {
    // Codex counts the cache in the input.
    const cached = counts.cachedInputTokens ?? 0;
    const input = (counts.inputTokens ?? 0) - (tool === "codex" ? cached : 0);
    total.input += Math.max(input, 0);
    total.output += counts.outputTokens ?? 0;
    if (counts.cachedInputTokens !== undefined)
      cacheRead = (cacheRead ?? 0) + cached;
    known = true;
  };

  const read = (counts: Counts, ended: boolean) => {
    // Every tool that names dollars names the sum of the whole chat.
    if (tool !== "codex") usd = Math.max(usd, counts.totalCostUsd ?? 0);
    if (counts.inputTokens === undefined) return;
    if (tool === "claude") {
      // One sum for each turn, given at its end.
      if (ended) add(counts);
    } else if (tool === "codex") {
      // Only the last request is named, each time anew. Add up what changes.
      const now = `${counts.inputTokens} ${counts.cachedInputTokens} ${counts.outputTokens}`;
      if (now !== seen) add(counts);
      seen = now;
    } else {
      // OpenCode names the sum of the whole chat.
      total.input = Math.max(total.input, counts.inputTokens);
      total.output = Math.max(total.output, counts.outputTokens ?? 0);
      if (counts.cachedInputTokens !== undefined)
        cacheRead = Math.max(cacheRead ?? 0, counts.cachedInputTokens);
      known = true;
    }
  };

  return {
    update: (counts) => read(counts, false),
    turnEnd: (counts) => read(counts, true),
    started() {
      ran = true;
    },
    change(next) {
      before = { ...total, cacheRead: cacheRead ?? 0, usd };
      model = next;
      known = false;
      ran = false;
    },
    result() {
      // A run that was ended before it named any number is still on record.
      if (!known && !ran) return undefined;
      const dollars = usd - before.usd;
      return {
        provider: tool,
        model,
        size: asked.size,
        input: total.input - before.input,
        output: total.output - before.output,
        ...(cacheRead === undefined
          ? {}
          : { cacheRead: cacheRead - before.cacheRead }),
        // 0 dollars for work that was done means that the price is not known.
        ...(dollars > 0 ? { usd: dollars } : {}),
        howKnown: dollars > 0 ? "reported" : "not_known",
        coveredByPlan: asked.coveredByPlan,
      };
    },
  };
}
