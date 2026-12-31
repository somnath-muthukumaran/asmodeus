// What people did, in words. The server gives the old and the new value as they
// were stored.
import {
  type AccessTable,
  type ActivityEntry,
  type ActivityKind,
  accessDefaults,
  type DecisionKind,
  type DocsRepository,
  decisionDefaults,
  type Feature,
  type Me,
  type ModelChoice,
  may,
  type ProviderProfile,
  type ProviderRules,
  type Role,
  type StandIn,
  type Strategy,
  type ToolRules,
  type WorkDay,
} from "@asmodeus/contracts";
import { roleNames, whoCan } from "../../../app/words.ts";
import { dollars } from "../../../parts/decision/money.ts";
import {
  effortName,
  sizeName,
  skillName,
  wordOf,
} from "../../arsenal/agents/words.ts";
import { modelName, providerName } from "../../running/rows.ts";
import { weekText } from "../general/words.ts";
import { dayText } from "../people/words.ts";
import { difference } from "../strategies/words.ts";
import { internetName } from "../tools/words.ts";

export const kinds: { value: "" | ActivityKind; label: string }[] = [
  { value: "", label: "Everything" },
  { value: "decisions", label: "Decisions" },
  { value: "settings", label: "Settings" },
  { value: "agents", label: "Agents and skills" },
  { value: "people", label: "People" },
];

export const keyOf = ({ number, change = 0 }: ActivityEntry) =>
  `${number}-${change}`;

const decisionName = (kind: string) =>
  decisionDefaults.decisions.find((one) => one.key === kind)?.name ?? kind;

const featureName = (key: string) =>
  accessDefaults.features.find((one) => one.key === key)?.name ?? key;

const levels: Record<string, string> = {
  off: "Off",
  view: "View",
  edit: "Edit",
  on: "On",
};

const saidYes: Partial<Record<DecisionKind, string>> = {
  what: "approved what to build:",
  look: "signed the screens of",
  plan_price: "approved the plan and the price of",
  accept: "accepted",
  questions: "answered a question on",
};

const provided: Record<string, string> = {
  whenUsedUp: "what happens when a plan is used up",
  warnAt: "when people are warned about a plan",
  order: "which provider comes next",
  providersOff: "which providers are allowed",
  modelsOff: "which models are allowed",
  profiles: "the shared profiles",
  caps: "the limits of the shared profiles",
};

const ruled: Record<string, string> = {
  internet: "what agents can reach on the internet",
  protectedFiles: "the protected files",
  run: "the commands that run without asking",
  ask: "the commands that ask a person first",
  never: "the commands that never run",
  toolsOff: "which tools are off",
};

const agentParts: Record<string, string> = {
  size: "the size of model",
  effort: "the effort",
  skills: "the skills",
  tools: "the tools",
  instructions: "the instructions",
  when: "the kind of work",
};

function decided({ kind, did, item, question }: Decision): string {
  const about = item ? `${item.number} ${item.title}` : `“${question}”`;
  const name = `“${decisionName(kind)}”`;
  if (did === "send_back") return `asked for changes to ${about}`;
  if (did === "take_back") return `took back the answer to ${name}: ${about}`;
  return `${saidYes[kind] ?? `decided ${name}:`} ${about}`;
}
type Decision = NonNullable<ActivityEntry["decision"]>;

/** The rest of a sentence that begins with the person. */
export function didWhat(entry: ActivityEntry): string {
  const { decision, invited, setting, about } = entry;
  if (decision) return decided(decision);
  if (invited) {
    const roles = invited.roles.map((role) => roleNames[role]).join(" and ");
    return `invited ${invited.name} as ${roles}`;
  }
  if (!setting) return "changed a setting";
  const { before, after, part = "" } = setting;
  switch (setting.setting) {
    case "organisation_name":
      return "changed the name of the organisation";
    case "organisation_short_name":
      return "changed the short name of the organisation";
    case "organisation_owner":
      return after
        ? `asked ${entry.names?.[String(after)] ?? "somebody"} to become the Owner`
        : "ended the question who becomes the Owner";
    case "time_zone":
      return "changed the time zone";
    case "work_days":
      return "changed the working week";
    case "currency":
      return "changed the currency in which costs are shown";
    case "signed_in_days":
      return "changed how long a computer stays signed in";
    case "log_time":
      return "changed how long run logs are kept";
    case "docs_place":
      return "changed where the documents of all apps are kept";
    case "storage":
      return after === "team_server"
        ? "moved the organisation to a team server"
        : "moved the organisation to one computer";
    case "sign_in_code":
      return "signed in with a code that was made on the server";
    case "app_name":
      return "changed the name of the app";
    case "app_key":
      return "changed the key of the app";
    case "docs_repository":
      return "changed where the documents are kept";
    case "app_strategy":
      return "moved the app to another strategy";
    case "archived":
      return after ? "archived the app" : "brought the app back";
    case "default_strategy":
      return "changed the strategy for new apps";
    case "strategy": {
      const name = ((after ?? before) as Strategy).name;
      if (before === undefined) return `added the strategy ${name}`;
      if (after === undefined) return `deleted the strategy ${name}`;
      return `changed the strategy ${name}`;
    }
    case "providers":
      return `changed ${provided[part] ?? "the rules for providers"}`;
    case "access": {
      const [feature = "", role = ""] = part.split("/");
      return `changed what ${roleNames[role as Role]} may do: ${featureName(feature)}`;
    }
    case "decision_rule":
      return `changed who decides: ${decisionName(part)}`;
    case "tool_rules":
      return `changed ${ruled[part] ?? "the rules for agents"}`;
    case "models":
      return `changed the model for ${sizeName(part).toLowerCase()} work`;
    case "agent": {
      const agent = entry.agent ?? "agent";
      if (part === "off") {
        return `turned the ${agent} ${after ? "off" : "on"}`;
      }
      if (part === "added") return `added the agent ${agent}`;
      return `changed ${agentParts[part] ?? "the setup"} of the ${agent}`;
    }
    case "skill": {
      const skill = entry.skill ?? "skill";
      if (part === "added") return `added the skill ${skill}`;
      if (part === "deleted") {
        return `${after ? "deleted" : "brought back"} the skill ${skill}`;
      }
      if (part === "name") return "changed the name of a skill";
      if (part === "when") return `changed what the skill ${skill} is for`;
      if (part === "text") return `changed the text of the skill ${skill}`;
      return `turned the skill ${skill} ${after ? "off" : "on"}`;
    }
    case "person_role":
      return `changed the role of ${about?.name ?? "somebody"}`;
    case "person_status":
      // An answer to an invitation is given by the person.
      if (before === "invited" && after === "active") {
        return "joined the organisation";
      }
      if (after === "deactivated") {
        return before === "invited"
          ? `took back the invitation of ${about?.name ?? "somebody"}`
          : `deactivated ${about?.name ?? "somebody"}`;
      }
      return after === "invited"
        ? `invited ${about?.name ?? "somebody"} again`
        : `reactivated ${about?.name ?? "somebody"}`;
    case "person_apps":
      return `changed the apps of ${about?.name ?? "somebody"}`;
    case "stand_in":
      return after
        ? `named a stand-in for ${about?.name ?? "somebody"}`
        : `ended the time away of ${about?.name ?? "somebody"}`;
    case "month_limit":
      if (typeof before !== "number" || typeof after !== "number") {
        return typeof before === "number"
          ? "took the limit of a month away"
          : typeof after === "number"
            ? "set a limit for a month"
            : "changed the limit of a month";
      }
      return `${after > before ? "raised" : "lowered"} the limit of a month`;
  }
}

/** Of a long text only how it begins. */
const beginning = (value: unknown) => {
  const words = String(value).replace(/\s+/g, " ").trim();
  return words.length > 160 ? `${words.slice(0, 159)}…` : words;
};

const list = (names: string[], none: string) =>
  names.length ? names.join(", ") : none;

/** One value as people read it, or nothing where it says no more. */
function valueText(
  { setting: { setting, part } = { setting: "archived" }, names }: Shown,
  value: unknown,
): string | undefined {
  switch (setting) {
    case "archived":
    case "storage":
    case "organisation_owner":
    case "strategy":
    case "person_status":
    case "person_apps":
      return undefined;
    case "person_role":
      return (value as Role[]).map((role) => roleNames[role]).join(", ");
    case "stand_in":
      return value ? `Until ${dayText((value as StandIn).backOn)}` : "Nobody";
    case "month_limit":
      return typeof value === "number" ? dollars(value) : "No limit";
    case "access":
      return levels[String(value)] ?? String(value);
    case "decision_rule": {
      const { roles, rule } = value as { roles: Role[]; rule: string };
      const who = roles.map((role) => roleNames[role]);
      return who.length > 1
        ? `${who.join(", ")}: ${rule === "one is enough" ? "one is enough" : "all of them"}`
        : who.join();
    }
    case "providers":
      return providerText(part ?? "", value);
    case "tool_rules":
      return part === "internet"
        ? internetName(value as ToolRules["internet"])
        : list(value as string[], "Nothing");
    case "models":
      return value ? wordOf(value as ModelChoice, false) : "The app chooses";
    case "agent":
      if (part === "size") return sizeName(String(value));
      if (part === "effort") return effortName(String(value));
      if (part === "skills")
        return list(
          (value as string[]).map((key) => skillName(key, names)),
          "None",
        );
      if (part === "tools") return list(value as string[], "None");
      if (part === "instructions") {
        return value ? beginning(value) : "The built-in ones";
      }
      return part === "when" ? String(value) : undefined;
    case "skill":
      return ["name", "when", "text"].includes(part ?? "")
        ? beginning(value)
        : undefined;
    case "work_days":
      return weekText(value as WorkDay[]);
    case "signed_in_days":
      return `${String(value)} days`;
    case "docs_place":
      return value
        ? (value as DocsRepository).address
        : "In each app's repository";
    case "sign_in_code": {
      const { computer, madeAt } = value as Record<string, string>;
      return `${computer}, with a code made on ${dayText((madeAt ?? "").slice(0, 10))}`;
    }
    case "docs_repository":
      return value ? (names?.[String(value)] ?? "A repository") : "Not set";
    default:
      return names?.[String(value)] ?? String(value);
  }
}
type Shown = Pick<ActivityEntry, "setting" | "names">;

function providerText(part: string, value: unknown): string {
  switch (part) {
    case "whenUsedUp":
      return value === "next"
        ? "Hand off to the next provider"
        : "Pause and ask";
    case "warnAt":
      return `${Math.round(Number(value) * 100)}%`;
    case "order":
      return list((value as string[]).map(providerName), "The usual order");
    case "providersOff":
      return (value as string[]).length
        ? `Off: ${(value as string[]).map(providerName).join(", ")}`
        : "All are allowed";
    case "modelsOff": {
      const off = value as ModelChoice[];
      return off.length
        ? `Off: ${off.map((one) => modelName(one.model, false)).join(", ")}`
        : "All are allowed";
    }
    case "profiles":
      return list(
        ((value ?? []) as ProviderProfile[]).map((one) => one.name),
        "None",
      );
    default: {
      const caps = value as ProviderRules["caps"];
      return caps
        ? `${dollars(caps.personUSD)} a person, ${dollars(caps.organisationUSD)} together`
        : "The usual ones";
    }
  }
}

const moneyParts = ["profiles", "caps"];

/** The server left the amounts out. */
export const amountsHidden = ({ setting }: ActivityEntry) =>
  !!setting &&
  setting.before === undefined &&
  setting.after === undefined &&
  (setting.setting === "month_limit" ||
    moneyParts.includes(setting.part ?? ""));

/** What it was and what it is, as rows. */
export function details(entry: ActivityEntry): [string, string][] {
  const { setting } = entry;
  if (!setting || amountsHidden(entry)) return [];
  if (setting.setting === "strategy") {
    const { before, after } = setting;
    if (!before || !after) return [];
    const [was, will] = [before as Strategy, after as Strategy];
    const { stops, starts } = difference(was, will);
    const rows: [string, string][] = [];
    if (was.name !== will.name) {
      rows.push(["Before", was.name], ["After", will.name]);
    }
    if (stops.length) rows.push(["Stops", stops.join(". ")]);
    if (starts.length) rows.push(["Starts", starts.join(". ")]);
    const [old, now] = [was.ticketBudgetUSD, will.ticketBudgetUSD];
    if (old !== now) {
      rows.push([
        "A ticket asks above",
        `${dollars(now)}, before ${dollars(old)}`,
      ]);
    }
    if (was.copiesAtOnce !== will.copiesAtOnce) {
      rows.push([
        "Agents at once",
        `${will.copiesAtOnce}, before ${was.copiesAtOnce}`,
      ]);
    }
    return rows;
  }
  if (setting.setting === "sign_in_code") {
    return [["How", valueText(entry, setting.after) ?? ""]];
  }
  const before = valueText(entry, setting.before);
  const after = valueText(entry, setting.after);
  return before === undefined || after === undefined
    ? []
    : [
        ["Before", before],
        ["After", after],
      ];
}

const mayAll = (me: Me, needs: Feature[]) =>
  needs.every((one) => may(me, one, one === "costs" ? "view" : "edit"));

/** If it can be set back by this person, and what stands there if not. */
export function restoring(
  entry: ActivityEntry,
  me: Me,
): { can: boolean; note?: string } {
  if (entry.decision) {
    return {
      can: false,
      note: "A decision stays, because work was built on it.",
    };
  }
  if (!entry.needs?.[0]) return { can: false };
  if (entry.current) {
    return { can: false, note: "It is set like this again." };
  }
  return mayAll(me, entry.needs)
    ? { can: true }
    : {
        can: false,
        note: `${whoMay(me.access, entry.needs[0])} can restore it.`,
      };
}
const whoMay = (access: AccessTable, feature: Feature) =>
  whoCan(access, feature, "edit");

const places: Partial<Record<string, string>> = {
  idea: "/ideas",
  ticket: "/tickets",
  release: "/releases",
};

export function linkOf(
  entry: ActivityEntry,
  me: Me,
): { label: string; path: string } | undefined {
  const item = entry.decision?.item;
  const place = item && places[item.kind];
  if (place && item.number) {
    return { label: `Open ${item.number}`, path: `${place}/${item.number}` };
  }
  return entry.invited && may(me, "people", "view")
    ? { label: "Open People", path: "/settings/people" }
    : undefined;
}

/** "Today, 22 Dec", and the year when it is another one. */
export function dayName(at: Date, now: Date): string {
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const same = (other: Date) => at.toDateString() === other.toDateString();
  const day = same(now)
    ? "Today"
    : same(yesterday)
      ? "Yesterday"
      : at.toLocaleDateString("en-GB", { weekday: "long" });
  const date = at.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    ...(at.getFullYear() !== now.getFullYear() && { year: "numeric" }),
  });
  return `${day}, ${date}`;
}

export const timeOf = (at: Date) =>
  at.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
