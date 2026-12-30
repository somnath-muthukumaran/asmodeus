import {
  type OrganisationSetup,
  providerDefaults,
  type ToolCheck,
} from "@asmodeus/contracts";
import type { HowToStep } from "@asmodeus/ui";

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

export const tools = providerDefaults.providers.map(({ key, name }) => ({
  key,
  name,
}));

const list = (all: string[]) =>
  all.length > 1
    ? `${all.slice(0, -1).join(", ")} and ${all.at(-1)}`
    : (all[0] ?? "");

/** The line below the name of a tool. */
export function lineOf(check: ToolCheck, technical: boolean) {
  const version =
    technical && check.version ? `Version ${check.version}` : undefined;
  const words = {
    checking: undefined,
    // A tool can name very many models.
    works:
      check.models && check.models.length > 4
        ? `${check.models.length} models`
        : list(check.models ?? []),
    not_installed: "Not installed on this computer",
    needs_sign_in: "Installed, but not signed in",
    failed: check.reason ?? "The tiny task failed",
  }[check.state];
  return [words, version].filter(Boolean).join(" · ") || undefined;
}

/** What the person does in a terminal. Empty when there is nothing. */
export function howTo({ state, commands = [] }: ToolCheck): HowToStep[] {
  if (!commands.length) return [];
  const last = { text: "Come back here and press Check again." };
  const begin = { text: "Open the Terminal app on this computer." };
  if (state === "not_installed") {
    return [
      begin,
      ...commands.map((command, at) => ({
        text:
          at === commands.length - 1 && at > 0
            ? "Then sign in with this line."
            : at === 0
              ? "Paste this line and press Enter."
              : "Then paste this line.",
        command,
      })),
      last,
    ];
  }
  return [
    begin,
    {
      text:
        state === "needs_sign_in"
          ? "Paste this line and press Enter. The tool has its own sign-in, and Asmodeus never sees it."
          : "Paste this and press Enter. It asks for the password of an administrator, and Asmodeus never sees it.",
      command: commands.join("\n"),
    },
    last,
  ];
}
