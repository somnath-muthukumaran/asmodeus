// What agents may reach and run, in words, and what a change may not do.
import {
  agentDefaults,
  type ToolRules,
  toolDefaults,
} from "@asmodeus/contracts";

export type Internet = ToolRules["internet"];
export type List = keyof ToolRules["commands"];

export const internet: { value: Internet; label: string; line: string }[] = [
  {
    value: "none",
    label: "Nothing",
    line: "The safest. Agents cannot install parts of software.",
  },
  {
    value: "registry",
    label: "Only to install parts of software",
    line: "From npm, PyPI and the like. Recommended.",
  },
  {
    value: "any",
    label: "Any website",
    line: "A page can try to mislead an agent. Each website asks a person first.",
  },
];

export const internetName = (value: Internet) =>
  internet.find((one) => one.value === value)?.label ?? value;

export const summary = (value: Internet) =>
  value === "any"
    ? "Careful: agents work only in this app, but they can ask to open any website."
    : `Safe: agents work only in this app and cannot reach the internet${
        value === "registry" ? ", except to install parts of software" : ""
      }. You can leave this page as it is.`;

export const always = [
  {
    name: "Every agent works in a closed space",
    text: "It can write only in the folder of its own task. If that space cannot start, the agent does not start.",
  },
  {
    name: "A separate folder for each task",
    text: "Tasks never share a working copy.",
  },
  {
    name: "Each task changes one repository",
    text: "It can read the others of this app and the docs, and nothing outside.",
  },
  {
    name: "Secrets are never read or written",
    text: "The protected files below stay closed, and a key in a text is covered.",
  },
];

export const lists: { key: List; name: string; text: string }[] = [
  { key: "run", name: "Run without asking", text: "Safe and repeatable" },
  {
    key: "ask",
    name: "Ask a person first",
    text: "An Inbox card before it runs",
  },
  { key: "never", name: "Never", text: "Refused, even if asked" },
];

/** Protected in every app, for good. */
export const alwaysProtected = toolDefaults.protectedFiles;

const risks: Record<string, string> = {
  "rm -rf /": "An agent could delete every file it can reach.",
  "git push --force":
    "An agent could overwrite the work of other people on the code host.",
  "deploy to production":
    "An agent could put unfinished work in front of customers.",
  "prisma migrate deploy": "An agent could change the database without asking.",
};

/** What can happen when a command is taken off a list. */
export function risk(list: List, command: string): string {
  if (list === "never") {
    return `${risks[command] ?? "An agent could run it."} Without this rule it is treated like any other command.`;
  }
  return risks[command] ?? "An agent could run it without asking.";
}

const plain = (text: string) => text.trim().toLowerCase().replace(/\s+/g, " ");
const covers = (all: string[], command: string) =>
  all.find(
    (one) =>
      plain(command) === plain(one) ||
      plain(command).startsWith(`${plain(one)} `),
  );

/** Why a command does not belong on a list, or nothing. */
export function clash(
  { run, ask, never }: ToolRules["commands"],
  list: List,
  command: string,
): string | undefined {
  if (covers({ run, ask, never }[list], command)) {
    return "It is on this list already.";
  }
  if (list === "never") return undefined;
  const refused = covers(never, command);
  if (refused) {
    return `“${refused}” is on Never, so this stays refused. Take it off Never first.`;
  }
  return covers(list === "run" ? ask : run, command)
    ? `It is on “${list === "run" ? "Ask a person first" : "Run without asking"}” already. Take it off there first.`
    : undefined;
}

export function closesAll(pattern: string) {
  return /^[*/. ]*$/.test(pattern);
}

const agentName = (key: string) =>
  agentDefaults.agents.find((one) => one.key === key)?.name ?? key;

type Tool = { name: string; text: string; usedBy: string; fixed: boolean };

/** What agents work with. Only what is really connected. */
export const tools: Tool[] = [
  {
    name: "Task briefing",
    text: "What the task is about, the screen map and the docs",
    usedBy: "every agent",
    fixed: true,
  },
  ...agentDefaults.tools
    .filter((one) => one.connected)
    .map((one) => ({
      name: one.name,
      text:
        one.name === "Package manager"
          ? "Adds new parts of software, each after a yes. What the code names already is installed also when this is off."
          : one.about,
      usedBy: one.everyAgent
        ? "every agent"
        : `${one.agents.map(agentName).join(" and ")}, unless Arsenal says otherwise`,
      fixed: one.default === "always on",
    })),
];
