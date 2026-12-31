import type { OrganisationSetup } from "@asmodeus/contracts";

export const steps = [
  "Organisation",
  "AI providers",
  "Start",
  "Your code or your idea",
  "People",
];

export type Mostly = NonNullable<OrganisationSetup["mostly"]>;

export const mostly: { value: Mostly; label: string; hint: string }[] = [
  {
    value: "product",
    label: "Product",
    hint: "Your place is Ideas, where ideas become requirements and screens.",
  },
  {
    value: "design",
    label: "Design",
    hint: "Your place is with the screens, to draw and sign.",
  },
  {
    value: "developer",
    label: "Developer",
    hint: "Your place is Tickets, with plans and reviews.",
  },
  {
    value: "qa",
    label: "QA",
    hint: "Your place is Inbox, with the tickets to try.",
  },
  {
    value: "lead",
    label: "Lead",
    hint: "You say yes to plans, prices and releases.",
  },
  {
    value: "admin",
    label: "Admin",
    hint: "You set up people, budgets and what agents may use.",
  },
];
