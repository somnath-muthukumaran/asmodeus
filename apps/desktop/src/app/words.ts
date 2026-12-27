import { type AccessTable, type Role, rolesWith } from "@asmodeus/contracts";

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

/** What a person reads when their role may not see a page. */
export function notSeen(table: AccessTable, page: string): string {
  const who = rolesWith(table, "people", "edit").map((role) => inText[role]);
  const last = who.pop() ?? "";
  const text = who.length ? `${who.join(", ")} or ${last}` : last;
  return `Your role does not see ${page}. ${text.charAt(0).toUpperCase()}${text.slice(1)} can change that.`;
}
