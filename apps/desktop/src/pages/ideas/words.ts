// The words and tones of the Ideas page.
import { type Horizon, type IdeaState, states } from "@asmodeus/contracts";
import type { Tone } from "@asmodeus/ui";

/** The columns of the board, in the order an idea passes them. */
export const columns: {
  id: string;
  title: string;
  tone: Tone;
  states: IdeaState[];
}[] = [
  { id: "new", title: "New", tone: "neutral", states: ["draft", "new"] },
  {
    id: "discovery",
    title: "Discovery",
    tone: "neutral",
    states: ["discovery"],
  },
  {
    id: "requirements",
    title: "Requirements",
    tone: "info",
    states: ["requirements"],
  },
  {
    id: "screens",
    title: "Screens",
    tone: "info",
    states: ["screen_map", "screens"],
  },
  {
    id: "split",
    title: "Split into tickets",
    tone: "warn",
    states: ["split"],
  },
  {
    id: "in_build",
    title: "In build",
    tone: "good",
    states: ["in_build", "done"],
  },
];

export const stateName = (state: IdeaState) =>
  states.idea.states[state]?.name ?? state;

export const toneOf = (state: IdeaState): Tone =>
  state === "done"
    ? "neutral"
    : (columns.find((column) => column.states.includes(state))?.tone ??
      "neutral");

export const horizons: { id: Horizon; title: string; line: string }[] = [
  { id: "now", title: "Now", line: "Being worked on this quarter" },
  { id: "next", title: "Next", line: "Lined up after the current work" },
  { id: "later", title: "Later", line: "Worth doing, not planned yet" },
];

export const screensWords = (change: boolean | undefined) =>
  change === undefined
    ? { word: "Not set yet", title: "Chosen with the requirements" }
    : change
      ? { word: "Some screens", title: "A screen is new or changes" }
      : { word: "No screens", title: "Only work behind the screens" };

/** Said to those who see an idea only when its tickets are ready. */
export const preparing = (n: number) =>
  `You see an idea when its tickets are ready. ${n} more ${n === 1 ? "is" : "are"} being prepared.`;
