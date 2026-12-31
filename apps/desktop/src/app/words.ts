import {
  type AccessTable,
  type Feature,
  type Role,
  rolesWith,
} from "@asmodeus/contracts";

export const roleNames: Record<Role, string> = {
  owner: "Owner",
  admin: "Admin",
  lead: "Lead",
  product: "Product",
  design: "Design",
  developer: "Developer",
  qa: "QA",
};

/** How a role stands in a sentence. */
const inText: Record<Role, string> = {
  owner: "the Owner",
  admin: "an Admin",
  lead: "the Lead",
  product: "Product",
  design: "Design",
  developer: "a developer",
  qa: "QA",
};

/** Several roles as they stand in a sentence, for example "a developer or the Lead". */
export const rolesInText = (roles: readonly Role[]) =>
  roles.map((role) => inText[role]).join(" or ");

/** Who may do it with the work of others, as the start of a sentence. */
export function whoCan(
  table: AccessTable,
  feature: Feature,
  wanted: "view" | "edit" | "on",
): string {
  const who = rolesWith(table, feature, wanted).map((role) => inText[role]);
  const last = who.pop() ?? "";
  const text = who.length ? `${who.join(", ")} or ${last}` : last;
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}`;
}

/** What a person reads when their role may not see a page. */
export function notSeen(table: AccessTable, page: string): string {
  return `Your role does not see ${page}. ${whoCan(table, "people", "edit")} can change that.`;
}
