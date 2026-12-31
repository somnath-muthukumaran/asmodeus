// What roles may do and what changes with another one, in words.
import {
  type AccessTable,
  type AppShort,
  accessDefaults,
  decisionDefaults,
  levelOfRole,
  type PersonRow,
  type Role,
} from "@asmodeus/contracts";
import type { Tone } from "@asmodeus/ui";
import { roleNames, whoCan } from "../../../app/words.ts";

export const page = "/settings/people";

const about: Record<Role, string> = {
  owner: "Everything, including Settings",
  admin: "Settings, people and costs; no decisions about the product",
  lead: "Says yes to plans and releases; runs Arsenal",
  product: "Shapes the work and says what is wanted",
  design: "Draws screens and signs them off",
  developer: "Builds, tries the result, watches runs",
  qa: "Tries the result and accepts it",
};

export const roles = accessDefaults.roles.map((value) => ({
  value,
  label: roleNames[value],
  lines: [about[value]],
}));

/** Owners and Admins are named after they have joined. */
export const inviteRoles = roles.filter(
  ({ value }) => value !== "owner" && value !== "admin",
);

export const statuses: Record<
  PersonRow["status"],
  { word: string; tone: Tone }
> = {
  active: { word: "Active", tone: "good" },
  invited: { word: "Invited", tone: "info" },
  deactivated: { word: "Deactivated", tone: "neutral" },
};

export const rolesOf = (person: Pick<PersonRow, "roles">) =>
  person.roles.map((role) => roleNames[role]).join(", ");

/** "a Lead", "an Owner". */
export const oneRole = (role: Role) =>
  `${/^[AEIOU]/.test(roleNames[role]) ? "an" : "a"} ${roleNames[role]}`;

type Rules = Pick<AppShort, "id" | "name" | "decisionRules">;
type Decided = { name: string; app: string | undefined };

/** What roles decide, in each app, because an app can have rules of its own. */
function decisions(roles: readonly Role[], apps: readonly Rules[]): Decided[] {
  return decisionDefaults.decisions.flatMap((one) =>
    (apps.length ? apps : [undefined]).flatMap((app) => {
      const by = app?.decisionRules?.[one.key]?.roles ?? one.roles;
      return roles.some((role) => by.includes(role))
        ? [{ name: one.name, app: app?.name }]
        : [];
    }),
  );
}

/** The decisions once each, with their apps where it is not all of them. */
const named = (all: readonly Decided[], apps: readonly Rules[]) =>
  [...Map.groupBy(all, (one) => one.name)].map(([name, some]) => ({
    name,
    only:
      some.length < apps.length
        ? ` in ${some.map((one) => one.app).join(" and ")}`
        : "",
  }));

/** Every page and action a role opens, each as a few words. */
const opens = (table: AccessTable, role: Role): string[] =>
  accessDefaults.features.flatMap(({ key, name }) => {
    const level = levelOfRole(table, role, key);
    if (level === "on") return [name];
    return [
      ...(level !== "off" ? [`See ${name}`] : []),
      ...(level === "edit" ? [`Edit ${name}`] : []),
    ];
  });

/** What a person loses and gains with another role, in the apps they have. */
export function difference(
  table: AccessTable,
  from: Role[],
  to: Role,
  apps: readonly Rules[],
) {
  const before = [...new Set(from.flatMap((role) => opens(table, role)))];
  const after = opens(table, to);
  const decided = decisions(from, apps);
  const decides = decisions([to], apps);
  const less = <T>(all: T[], some: T[]) => {
    const known = new Set(some.map((one) => JSON.stringify(one)));
    return all.filter((one) => !known.has(JSON.stringify(one)));
  };
  const words = (all: Decided[]) =>
    named(all, apps).map(({ name, only }) => `Decide “${name}”${only}`);
  return {
    loses: [...less(before, after), ...words(less(decided, decides))],
    gains: [...less(after, before), ...words(less(decides, decided))],
  };
}

/** What a person may do now, as lines with a name. */
export function mayLines(
  table: AccessTable,
  person: Pick<PersonRow, "roles">,
  apps: readonly Rules[],
): { title: string; note: string }[] {
  if (person.roles.includes("owner")) {
    return ["Edits", "Views", "Can also", "Decides"].map((title) => ({
      title,
      note: "Everything",
    }));
  }
  const at = (level: string) =>
    accessDefaults.features
      .filter(({ key }) => {
        const has = person.roles.map((role) => levelOfRole(table, role, key));
        // The highest one of all roles counts.
        return level === "view"
          ? has.includes("view") && !has.includes("edit")
          : (has as string[]).includes(level);
      })
      .map((one) => one.name)
      .join(", ");
  const decides = named(decisions(person.roles, apps), apps)
    .map(({ name, only }) => name + only)
    .join(", ");
  return [
    { title: "Edits", note: at("edit") || "Only their own work" },
    { title: "Views", note: at("view") || "Nothing more" },
    { title: "Can also", note: at("on") || "Nothing more" },
    { title: "Decides", note: decides || "No decisions" },
  ];
}

const only = (
  person: PersonRow,
  role: Role,
  people: readonly PersonRow[],
): boolean => {
  const has = (one: PersonRow) =>
    one.status === "active" && one.roles.includes(role);
  return has(person) && !people.some((one) => one !== person && has(one));
};

export const onlyOwner = (person: PersonRow, people: readonly PersonRow[]) =>
  only(person, "owner", people);

/** Why the role of a person stays as it is, or nothing. */
export function roleLocked(
  person: PersonRow,
  people: readonly PersonRow[],
  me: { id: string; roles: Role[] },
  table: AccessTable,
  edits: boolean,
): string | undefined {
  if (!edits) return `${whoCan(table, "people", "edit")} can change this.`;
  if (person.id === me.id) return "You cannot change your own role.";
  if (person.status === "deactivated") {
    return `${person.name} cannot sign in. Reactivate them to change something.`;
  }
  if (person.roles.includes("owner") && !me.roles.includes("owner")) {
    return "Only an Owner changes an Owner.";
  }
  if (only(person, "owner", people)) {
    return `${person.name} is the only Owner. Make someone else an Owner first.`;
  }
  if (only(person, "lead", people)) {
    return `${person.name} is the only Lead. Make somebody else a Lead first.`;
  }
  return undefined;
}

export const count = (
  n: number,
  one: string,
  many: string,
): string | undefined => (n ? `${n} ${n === 1 ? one : many}` : undefined);

const address = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** The addresses in a text, each once, and what is wrong with it. */
export function emailsIn(text: string, people: readonly PersonRow[]) {
  const emails = [
    ...new Set(
      text
        .split(/[\s,;]+/)
        .filter(Boolean)
        .map((one) => one.toLowerCase()),
    ),
  ];
  const wrong = emails.find((one) => !address.test(one));
  const here = people.find((one) => emails.includes(one.email.toLowerCase()));
  const error = !emails.length
    ? "Enter an email address."
    : wrong
      ? `“${wrong}” is not a full email address, such as name@company.com.`
      : here
        ? `${here.name} is ${
            here.status === "deactivated"
              ? "deactivated. Reactivate them instead"
              : `already ${here.status === "invited" ? "invited" : "here"} as ${rolesOf(here)}`
          }.`
        : emails.length > 50
          ? "Invite up to 50 people at once."
          : undefined;
  return { emails, error, here };
}

/** A day as "Mon 4 Jan", from "2027-01-04". */
export const dayText = (day: string) =>
  new Intl.DateTimeFormat("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(new Date(`${day}T00:00:00Z`));

/** The day a number of days from now, as the date field reads it. */
export function dayFrom(now: Date, days: number): string {
  const at = new Date(now.getFullYear(), now.getMonth(), now.getDate() + days);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}`;
}
