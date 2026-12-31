// Everything the Inbox says about a row, in words.
import {
  decisionDefaults,
  type InboxItem,
  type PersonShort,
  type Role,
  type StageKey,
  states,
  strategyDefaults,
} from "@asmodeus/contracts";
import type { IconName, StatusProps, Tone } from "@asmodeus/ui";
import { roleNames } from "../../app/words.ts";
import { dayText } from "../settings/people/words.ts";
import type { DecisionRow, NewsRow, Row } from "./rows.ts";

export type Names = { me: string; alone: boolean; people: PersonShort[] };

const list = (names: string[], last: "and" | "or") => {
  const end = names.at(-1) ?? "";
  return names.length > 1
    ? `${names.slice(0, -1).join(", ")} ${last} ${end}`
    : end;
};

/** More than three are too many to read. */
const some = (names: string[], last: "and" | "or") =>
  names.length > 3
    ? `${names.slice(0, 2).join(", ")} and ${names.length - 2} others`
    : list(names, last);

const sentence = (text: string) =>
  `${text.charAt(0).toUpperCase()}${text.slice(1)}`;

/** "you" comes first. People who are not known are left out. */
const namesOf = (ids: string[], { me, people }: Names) =>
  [...ids]
    .sort((a, b) => Number(b === me) - Number(a === me))
    .flatMap((id) => {
      if (id === me) return ["you"];
      const name = people.find((person) => person.id === id)?.name;
      return name ? [name] : [];
    });

/** The one line that says who decides an open card. Working alone, nothing. */
export function whoDecides(
  { card }: Pick<DecisionRow, "card">,
  who: Names,
): string {
  if (who.alone) return "";
  const { rule, mayDecide, signatures } = card.decision;
  const waiting = card.waitsForIds;

  const oneOf = (roles: Role[]) => {
    const names = namesOf(waiting, who);
    if (waiting.includes(who.me)) {
      const others = names.filter((name) => name !== "you");
      return others.length
        ? `You or ${some(others, "or")}. One is enough`
        : "You decide";
    }
    return `Waiting for ${
      names.length
        ? some(names, "or")
        : list(
            roles.map((role) => roleNames[role]),
            "or",
          )
    }`;
  };

  if (rule !== "each role signs") return oneOf(mayDecide);

  const open = mayDecide.filter(
    (role) => !signatures.some((s) => s.role === role),
  );
  const done = signatures.map(
    (s) => `${sentence(namesOf([s.personId], who)[0] ?? "Somebody")} signed`,
  );
  if (!done.length && open.length < 2) return oneOf(open);

  const holds = (id: string, role: Role) =>
    !!who.people.find((p) => p.id === id)?.roles.includes(role);
  // Who waits without having one of the roles stands in for an empty one.
  const standing = waiting.filter((id) => !open.some((r) => holds(id, r)));
  const groups = open.map((role) => {
    const own = waiting.filter((id) => holds(id, role));
    const names = namesOf(own.length ? own : standing, who);
    return names.length ? names : [roleNames[role]];
  });
  const texts = [...new Set(groups.map((names) => some(names, "or")))];
  const need = groups.some((names) => names.length > 1)
    ? texts.join(", and ")
    : list(texts, "and");

  if (done.length) {
    return [...done, ...(need ? [`Still needed: ${need}`] : [])].join(". ");
  }
  return `${open.length === 2 ? "Both" : "All"} must sign: ${need}`;
}

/** What became of an answered card. */
export function answered(row: DecisionRow, who: Names): string {
  const { state, signatures } = row.card.decision;
  const sent = state === "sent_back";
  // Who sent it back signed last.
  const signers = sent ? signatures.slice(-1) : signatures;
  // Alone, one person signs for each role.
  const names = namesOf([...new Set(signers.map((s) => s.personId))], who);
  const word = sent ? "Sent back" : "Signed";
  const by = names.length
    ? `${word} by ${some(names, "and")}`
    : sent
      ? word
      : "Answered";
  return row.counting ? `${by}. Takes effect in a moment` : by;
}

export const decisionName = (row: DecisionRow) =>
  decisionDefaults.decisions.find((d) => d.key === row.card.decision.kind)
    ?.name ?? "Decision";

export const icons: Record<DecisionRow["card"]["decision"]["kind"], IconName> =
  {
    what: "approve",
    look: "designs",
    plan_price: "approve",
    accept: "approve",
    release: "merge",
    budget: "limit",
    access: "req",
    conflict: "merge",
    stale: "stale",
    questions: "req",
    stuck: "req",
    idea: "shaping",
    bug: "bug",
    app: "plus",
    page: "knowledge",
    file: "knowledge",
  };

const ownStages: Partial<Record<StageKey, string>> = {
  map: "Screen map",
  screens: "Screens",
  tests: "Tests",
};

const stageName = (stage: StageKey) =>
  ownStages[stage] ??
  strategyDefaults.stages.find((s) => s.key === stage)?.name ??
  stage;

export function newsWords({ news, item }: NewsRow): {
  kind: string;
  icon: IconName;
  text: string;
} {
  if (news.kind === "merged") {
    return {
      kind: "In main",
      icon: "merge",
      text: "It was accepted and is in main.",
    };
  }
  if (news.kind === "finished") {
    return { kind: "Finished", icon: "approve", text: "The idea is done." };
  }
  if (news.kind === "declined") {
    return {
      kind: "Not going ahead",
      icon: "close",
      text: `${news.by ?? "Somebody"} declined your idea${news.why ? `: ${news.why}` : "."}`,
    };
  }
  if (news.kind === "wrote") {
    return {
      kind: "Message",
      icon: "inbox",
      text: `${news.by ?? "Somebody"} wrote to you about your idea: ${news.why ?? ""}`,
    };
  }
  if (news.kind === "handed") {
    return {
      kind: "Comment for you",
      icon: "chat",
      text: `${news.by ?? "Somebody"} gave you a comment on this screen: ${news.why ?? ""}`,
    };
  }
  if (news.kind === "app_agreed") {
    return {
      kind: "New app",
      icon: "approve",
      text: `${news.by ?? "Somebody"} agreed to the app you asked for. It is added next.`,
    };
  }
  if (news.kind === "invite_declined") {
    return {
      kind: "Invitation declined",
      icon: "close",
      text: `${news.by ?? "Somebody"} declined your invitation. If that was a mistake, invite them again.`,
    };
  }
  if (news.kind === "stands_in") {
    const name = news.by ?? "Somebody";
    return {
      kind: `You stand in for ${name}`,
      icon: "inbox",
      text: `${name} is away until ${dayText(news.why ?? "")}. Their decisions also come to your Inbox.`,
    };
  }
  if (news.kind === "took_over") {
    const name = news.by ?? "Somebody";
    return {
      kind: `You take over from ${name}`,
      icon: "inbox",
      text: `${name} left. What they held is yours now.`,
    };
  }
  if (news.kind === "app_declined") {
    return {
      kind: "No new app",
      icon: "close",
      text: `${news.by ?? "Somebody"} declined the app you asked for${news.why ? `: ${news.why}` : "."}`,
    };
  }
  if (news.kind === "owner_offered") {
    return {
      kind: "Become the Owner",
      icon: "req",
      text: `${news.by ?? "Somebody"} asks you to become the Owner of the organisation.`,
    };
  }
  if (news.kind === "agent_asked") {
    return {
      kind: "New agent",
      icon: "arsenal",
      text: `${news.by ?? "Somebody"} made the agent “${item.title}” and asks to have it added.`,
    };
  }
  if (news.kind === "page_asked") {
    return {
      kind: "A page to write",
      icon: "knowledge",
      text: `${news.by ?? "Somebody"} asks you to write the page “${item.title}”. Agents looked for it and found nothing.`,
    };
  }
  if (news.kind === "page_comment") {
    return {
      kind: "Comment on your page",
      icon: "chat",
      text: `${news.by ?? "Somebody"} wrote below “${item.title}”: ${news.why ?? ""}`,
    };
  }
  if (news.kind === "costs_asked") {
    return {
      kind: "Costs",
      icon: "req",
      text: `${news.by ?? "Somebody"} asks to see what the AI work costs.`,
    };
  }
  if (news.kind === "sign_in") {
    return {
      kind: "Sign in",
      icon: "req",
      text: `${news.by ?? "Somebody"} asks you to sign in to ${item.title}. Until then your tasks use another provider.`,
    };
  }
  if (news.kind === "usage") {
    return {
      kind: "Plan nearly used",
      icon: "limit",
      text: `${Math.floor((news.used ?? 0) * 100)}% of “${news.why ?? ""}” of your plan with ${item.title} is used.`,
    };
  }
  if (news.kind === "signed_out") {
    return {
      kind: "Sign in again",
      icon: "req",
      text: `Your sign-in to ${item.title} ran out. Until you sign in, your tasks use another provider.`,
    };
  }
  if (news.kind === "asked") {
    const who = news.asks ?? "Somebody";
    return {
      kind: "Question",
      icon: "help",
      text: news.byHand
        ? `${who} asks: do you still work on this? The agent waits until you hand it back.`
        : `${who} asks about the agent on your computer. Is this still needed?`,
    };
  }
  const agents = news.agents ?? 1;
  return {
    kind: agents > 1 ? `${agents} agents working` : "Agent working",
    icon: "running",
    text: news.stage
      ? `Working on ${stageName(news.stage)}.`
      : "Work is going on.",
  };
}

const tones: Record<string, Tone> = {
  requirements: "info",
  screen_map: "info",
  screens: "info",
  split: "warn",
  in_build: "good",
  done: "good",
  waiting_for_screens: "warn",
  dev_plan: "info",
  in_dev: "info",
  in_review: "info",
  in_test: "info",
  ready_to_release: "good",
  released: "good",
  merging: "info",
};

/** The state of an idea, ticket or release. Other things have none. */
export function stateOf({ kind, state }: InboxItem): StatusProps | undefined {
  if (kind !== "idea" && kind !== "ticket" && kind !== "release") return;
  const word = state ? states[kind].states[state]?.name : undefined;
  return word ? { word, tone: tones[state ?? ""] ?? "neutral" } : undefined;
}

/** How long ago, in few words. Nothing for less than a minute. */
function span(at: number, now: number): string {
  const minutes = Math.floor((now - at) / 60_000);
  if (minutes < 1) return "";
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)} h`;
  const days = Math.floor(minutes / 1440);
  return `${days} ${days === 1 ? "day" : "days"}`;
}

export function age(row: Row, now: number): string {
  const long = span(row.at, now);
  if (!long) return "just now";
  return row.type === "decision" && row.open
    ? `waiting ${long}`
    : `${long} ago`;
}
