// What the table of permissions shows, and which changes lead back.
import {
  type AccessChange,
  type AccessFeature,
  type AccessTable,
  type AppShort,
  accessDefaults,
  type DecisionDefault,
  decisionDefaults,
  type Level,
  levelOfRole,
  type Role,
  type RoleRule,
} from "@asmodeus/contracts";
import type { Level as Shown } from "@asmodeus/ui";
import { roleNames } from "../../../../app/words.ts";

/** The columns. The Owner always has full access. */
export const columns = accessDefaults.roles.filter((role) => role !== "owner");

const names: Record<Level, string> = {
  off: "Off",
  view: "View",
  edit: "Edit",
  on: "On",
};

const seen: Partial<Record<AccessFeature["key"], string>> = {
  costs: "Sees amounts of money",
  early: "Sees them from the first draft",
};

export const levelsOf = (feature: AccessFeature): Shown[] =>
  feature.levels.map((value) => ({
    value,
    label: names[value],
    strength: value === "off" ? "none" : value === "view" ? "some" : "full",
    note:
      value === "off"
        ? "Not shown to them"
        : value === "view"
          ? (seen[feature.key] ?? "Reads it, and works on their own")
          : (feature.editMeans ?? ""),
  }));

export const onOff: Shown[] = [
  { value: "off", label: "Off", strength: "none" },
  { value: "on", label: "On", strength: "full" },
];

/** What a role has when nobody changed anything. */
export const usual = (feature: AccessFeature, role: Role): Level =>
  feature.default[role as keyof AccessFeature["default"]];

const low = (name: string) => name.charAt(0).toLowerCase() + name.slice(1);

const list = (all: string[]) =>
  all.length > 1
    ? `${all.slice(0, -1).join(", ")} and ${all.at(-1)}`
    : (all[0] ?? "");

/** Every box that differs, as the change that brings `then` back. */
export const back = (then: AccessTable, now: AccessTable): AccessChange[] =>
  accessDefaults.features.flatMap(({ key }) =>
    columns.flatMap((role) => {
      const level = levelOfRole(then, role, key);
      return level === levelOfRole(now, role, key)
        ? []
        : [{ feature: key, role, level }];
    }),
  );

/** What brings roles back to the default. */
export const resets = (
  table: AccessTable,
  roles: readonly Role[],
): AccessChange[] =>
  accessDefaults.features.flatMap((feature) =>
    roles.flatMap((role) => {
      const level = usual(feature, role);
      return level === levelOfRole(table, role, feature.key)
        ? []
        : [{ feature: feature.key, role, level }];
    }),
  );

/** One sentence on a change, with what followed from it. */
export function said(
  change: AccessChange,
  before: AccessTable,
  after: AccessTable,
): string {
  const nameOf = (key: string) =>
    low(accessDefaults.features.find((one) => one.key === key)?.name ?? key);
  const also = back(after, before).filter(
    (one) => one.feature !== change.feature,
  );
  const more = list(also.map((one) => nameOf(one.feature)));
  const followed = !more
    ? ""
    : change.level === "off"
      ? `. Also off: ${more}`
      : `, and ${more} is now View`;
  return `${roleNames[change.role]}: ${nameOf(change.feature)} is now ${names[change.level]}${followed}.`;
}

export const ruleOf = (app: AppShort, decision: DecisionDefault): RoleRule =>
  app.decisionRules?.[decision.key] ?? {
    roles: decision.roles,
    rule: decision.rule,
  };

/** The decisions of an app that a reset of roles gives other roles. */
export const ruleResets = (app: AppShort, roles: readonly Role[]) =>
  decisionDefaults.decisions.flatMap((decision) => {
    const now = ruleOf(app, decision);
    const next = accessDefaults.roles.filter((role) =>
      (roles.includes(role) ? decision.roles : now.roles).includes(role),
    );
    const same =
      next.length === now.roles.length &&
      next.every((role) => now.roles.includes(role));
    // Somebody has to be able to decide it.
    return same || !next.length
      ? []
      : [{ kind: decision.key, now, next: { roles: next, rule: now.rule } }];
  });

/** How many boxes of a role differ from the default. */
export const changesOf = (
  table: AccessTable,
  app: AppShort | undefined,
  role: Role,
): number =>
  resets(table, [role]).length +
  (app
    ? decisionDefaults.decisions.filter(
        (one) =>
          one.roles.includes(role) !== ruleOf(app, one).roles.includes(role),
      ).length
    : 0);
