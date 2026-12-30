import type { SinceLastVisit } from "@asmodeus/contracts";
import type { IconName } from "@asmodeus/ui";
import { dollars } from "../../parts/decision/money.ts";
import { when } from "../../parts/time.tsx";

export function greeting(now: Date, name: string) {
  const hour = now.getHours();
  const day = hour < 12 ? "morning" : hour < 17 ? "afternoon" : "evening";
  return `Good ${day}, ${name.trim().split(/\s+/)[0]}`;
}

/** "now", "40 min", "2 h", "yesterday". */
export const shortTime = (at: string, now: Date) =>
  when(new Date(at), now).replace("just now", "now").replace(" ago", "");

export const waiting = (count: number) =>
  count === 1
    ? "1 decision waits in Inbox"
    : `${count} decisions wait in Inbox`;

export const working = (agents: number) =>
  agents === 1
    ? "1 agent works by itself"
    : `${agents} agents work by themselves`;

export const nothing = "Nothing waits for you, and no agent works";

/** What was done since the last visit, and what it cost. */
export function sinceWords({ done, usd = 0, notKnown }: SinceLastVisit) {
  const cost = usd > 0 && dollars(usd);
  const said = [
    done > 0 && `${done} done`,
    cost && `${cost} spent`,
    notKnown && `${cost ? "some" : "work"} without a known price`,
  ].filter(Boolean);
  return said.length ? `Since your last visit: ${said.join(", ")}` : "";
}

/** Each puts the start of a sentence into the box. */
export const shortcuts: { label: string; icon: IconName; start: string }[] = [
  { label: "Start an idea", icon: "shaping", start: "I have an idea: " },
  { label: "Report a bug", icon: "bug", start: "I found a bug: " },
  { label: "Change a screen", icon: "designs", start: "Change the screen " },
  { label: "Ask about the code", icon: "search", start: "In the code, how " },
];

export const question = "What do you want to build, change or know?";
