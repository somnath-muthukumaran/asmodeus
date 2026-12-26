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
    result() {
      // A run that was ended before it named any number is still on record.
      if (!known && !ran) return undefined;
      return {
        provider: tool,
        model: asked.model,
        size: asked.size,
        input: total.input,
        output: total.output,
        ...(cacheRead === undefined ? {} : { cacheRead }),
        // 0 dollars for work that was done means that the price is not known.
        ...(usd > 0 ? { usd } : {}),
        howKnown: usd > 0 ? "reported" : "not_known",
        coveredByPlan: asked.coveredByPlan,
      };
    },
  };
}
