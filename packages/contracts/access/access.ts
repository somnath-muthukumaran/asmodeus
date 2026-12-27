// May this person see or change something? The app only hides what the answer
// forbids. The server asks the same question again and decides.
import { accessDefaults } from "../src/defaults.ts";
import type { AccessTable, Feature, Level, Me, Role } from "../src/index.ts";

type Asker = Pick<Me, "alone" | "access"> & {
  person: Pick<Me["person"], "id" | "roles">;
};

const order: Level[] = ["off", "view", "edit", "on"];
const featureOf = (key: Feature) =>
  accessDefaults.features.find((f) => f.key === key);

/** The level of one role. What needs a feature that is off is off too. */
export function levelOfRole(
  table: AccessTable,
  role: Role,
  key: Feature,
): Level {
  const feature = featureOf(key);
  if (!feature) return "off";
  if (role === "owner") return feature.levels.at(-1) ?? "off";
  if (feature.needs && levelOfRole(table, role, feature.needs) === "off")
    return "off";
  return table[key]?.[role] ?? "off";
}

/** The highest level of all roles of a person. Alone, everything is allowed. */
export function levelOf(me: Asker, key: Feature): Level {
  const roles: Role[] = me.alone ? ["owner"] : me.person.roles;
  return roles
    .map((role) => levelOfRole(me.access, role, key))
    .reduce<Level>(
      (a, b) => (order.indexOf(b) > order.indexOf(a) ? b : a),
      "off",
    );
}

/**
 * View also allows changing what the person owns. `ownerId` is the owner of the
 * item that the question is about.
 */
export function may(
  me: Asker,
  key: Feature,
  wanted: Exclude<Level, "off">,
  ownerId?: string,
): boolean {
  const has = levelOf(me, key);
  if (wanted === "view") return has !== "off";
  if (wanted === "on") return has === "on";
  return has === "edit" || (has === "view" && ownerId === me.person.id);
}

/** The roles that may do it with the work of others, for texts that name them. */
export function rolesWith(
  table: AccessTable,
  key: Feature,
  wanted: Exclude<Level, "off">,
): Role[] {
  return accessDefaults.roles.filter((role) =>
    may(
      { alone: false, access: table, person: { id: "", roles: [role] } },
      key,
      wanted,
    ),
  );
}
