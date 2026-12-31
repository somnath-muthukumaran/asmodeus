// The words of the cards that show how a message was understood.
import {
  type AppShort,
  type components,
  decisionDefaults,
  type IdeaUntil,
  type RiskKind,
  type Role,
} from "@asmodeus/contracts";
import { roleNames } from "../../app/words.ts";
import { range } from "../../parts/decision/money.ts";

type Schemas = components["schemas"];
export type Wish = Schemas["Wish"];
export type WishKind = Schemas["WishKind"];
export type WishAnswer = Schemas["WishAnswer"];

export const kindWords: Record<WishKind, string> = {
  question: "Question",
  quick_fix: "Quick fix",
  exact: "The same change in many places",
  batch: "The same change in many places",
  clear_change: "Clear change",
  idea: "New idea",
};

/** What happens next. */
export const next: Record<WishKind, string> = {
  question: "It is answered here. Nothing is changed.",
  quick_fix:
    "It is one place, and nothing risky. The Builder fixes it, a Reviewer checks it, and somebody tries it.",
  exact:
    "Code makes the change in every place. A Reviewer checks it, and somebody tries it.",
  batch:
    "You get one page with the rule, and five files as a trial. Then several Builders work at once, and every place is checked against a list.",
  clear_change:
    "It is clear enough to build. It is split into tickets with their price, and each one is built, checked and tried.",
  idea: "It changes what people can do. First you get a short brief and the requirements to read. Then the screens, then the tickets with their price.",
};

export const riskWords: Record<RiskKind, string> = {
  money: "money",
  sign_in: "sign-in",
  personal_data: "personal data",
  migration: "moving stored data",
  breaks_agreement: "an agreement between parts",
};

export const risky = (risks: RiskKind[]) =>
  `Careful, this touches ${risks.map((r) => riskWords[r]).join(", ")}. So it is not a quick fix.`;

export const urgent = "It goes before all other work. No check is left out.";

/** A small change is a ticket. Everything bigger is an idea. */
export const isTicket = (kind: WishKind) =>
  kind === "quick_fix" || kind === "exact";

export function price(wish: Wish) {
  if (wish.priceNotKnown) return "Price not known";
  if (!wish.range) return undefined;
  const { low, high } = wish.range;
  return high <= 1 ? "under $1" : range(low, high);
}

/** How often a person still decides after this yes. */
export function yesLine(wish: Wish, alone: boolean) {
  const n = wish.yeses;
  if (n === undefined) return undefined;
  if (n === 0) return "No more yes after this";
  if (n === 1) {
    return isTicket(wish.kind) && !alone
      ? "1 more yes after this, when somebody tried it"
      : "1 more yes after this";
  }
  return alone
    ? `about ${n} yeses`
    : `about ${n} yeses, from the people of each role`;
}

export type Far = "all" | IdeaUntil;

export const fars = (kind: WishKind): { value: Far; label: string }[] =>
  kind === "clear_change" || kind === "idea"
    ? [
        { value: "all", label: "All the way" },
        ...(kind === "idea"
          ? [{ value: "what" as const, label: "Only the requirements" }]
          : []),
        { value: "look", label: "Up to the screens" },
        { value: "plan_price", label: "Up to the tickets" },
      ]
    : [];

const inText: Partial<Record<Role, string>> = {
  owner: "the Owner",
  admin: "an Admin",
  lead: "the Lead",
  developer: "a developer",
};

/** Who decides whether new work starts, as it stands in a sentence. */
export function decider(kind: WishKind, app: AppShort | undefined) {
  const key = isTicket(kind) ? "bug" : "idea";
  const roles =
    app?.decisionRules?.[key]?.roles ??
    decisionDefaults.decisions.find((d) => d.key === key)?.roles ??
    [];
  return roles.map((role) => inText[role] ?? roleNames[role]).join(" or ");
}

export const capital = (text: string) =>
  `${text.charAt(0).toUpperCase()}${text.slice(1)}`;
