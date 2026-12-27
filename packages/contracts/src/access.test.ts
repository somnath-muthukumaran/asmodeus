import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import {
  type AccessTable,
  accessDefaults,
  type Feature,
  levelOf,
  may,
  type Role,
  rolesWith,
} from "./index.ts";

const table = Object.fromEntries(
  accessDefaults.features.map((f) => [f.key, { ...f.default }]),
) as AccessTable;
const me = (roles: Role[], access = table, alone = false) => ({
  alone,
  access,
  person: { id: "me", roles },
});

// The server is tested with the same file.
it("answers like the server for every feature and role", () => {
  const answers = JSON.parse(
    readFileSync(new URL("../testdata/access.json", import.meta.url), "utf8"),
  ) as { feature: Feature; role: Role }[];
  expect(answers).toHaveLength(19 * 7);
  for (const { feature, role, ...want } of answers) {
    const who = me([role]);
    expect({ feature, role, ...want }).toEqual({
      feature,
      role,
      view: may(who, feature, "view"),
      changeOwn: may(who, feature, "edit", "me"),
      changeOthers: may(who, feature, "edit", "somebody"),
      do: may(who, feature, "on"),
    });
    expect(may(me([role], table, true), feature, "view")).toBe(true);
  }
});

it("takes the highest of several roles, and never what depends on something off", () => {
  expect(levelOf(me(["qa", "design"]), "ideas")).toBe("edit");
  const off = { ...table, ideas: { ...table.ideas, lead: "off" as const } };
  expect(may(me(["lead"], off), "start", "on")).toBe(false);
  expect(may(me(["owner"], off), "start", "on")).toBe(true);
  expect(may(me([]), "ideas", "view")).toBe(false);
  // Without an owner nothing is the own.
  expect(may(me(["qa"]), "tickets", "edit")).toBe(false);
});

it("names who may do something", () => {
  expect(rolesWith(table, "people", "edit")).toEqual(["owner", "admin"]);
});
