// Every size limit of a briefing, and when a chat counts as full.
import type { ModelSize } from "../providers/types.ts";

/** About four signs make one token. */
export const signsPerToken = 4;
export const tokensOf = (text: string) =>
  Math.ceil(text.length / signsPerToken);

/** The whole briefing, in tokens. */
export const whole: Record<ModelSize, number> = {
  small: 12_000,
  standard: 30_000,
  strong: 50_000,
};

/** One entry of each kind, in tokens. Goal, checks and the failure are never cut. */
export const entry = {
  files: 1500,
  handover: 6000,
  rules: 4000,
  decisions: 4000,
  screens: 6000,
  document: 8000,
  agreements: 2000,
  knowledge: 1500,
  outside: 3000,
  other: 1000,
};

/** When what is in the chat reaches this, a new one is started. */
export const newChatAt = 200_000;
export const newSmallChatAt = 100_000;
export const shareOfWindow = 0.6;

export const chatLimit = (size: ModelSize, window?: number) =>
  Math.min(
    size === "small" ? newSmallChatAt : newChatAt,
    window ? window * shareOfWindow : Number.POSITIVE_INFINITY,
  );
