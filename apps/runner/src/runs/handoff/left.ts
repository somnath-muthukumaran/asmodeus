// What the next agent is told when the one before could not write it itself.
import type { Step } from "../../providers/types.ts";

const line = (text: string, most: number) =>
  text.replace(/\s+/g, " ").trim().slice(0, most);

/** `folder` is left out of what is said: the next one works in another. */
export function leftBy(steps: Step[], folder: string): string {
  const here = (text: string) => text.replaceAll(`${folder}/`, "");
  const files = new Set<string>();
  const commands = new Map<string, string>();
  const said: string[] = [];
  for (const step of steps) {
    if (step.type === "file" && step.status === "done")
      files.add(here(step.path));
    if (step.type === "command" && step.status !== "running")
      commands.set(
        step.id,
        `${line(here(step.command), 200)} (${step.status === "done" ? "worked" : step.status})`,
      );
    if (step.type === "text" && step.text.trim())
      said.push(step.text.trim().slice(0, 2000));
  }
  if (!files.size && !commands.size && !said.length) return "";
  const list = (title: string, all: string[]) =>
    all.length ? [`${title}\n${all.map((one) => `- ${one}`).join("\n")}`] : [];
  return [
    "The agent before you had to end in the middle of its work. Code wrote this down from its steps.",
    ...list("Files it changed:", [...files].slice(-50)),
    ...list("Its last commands:", [...commands.values()].slice(-10)),
    ...(said.length
      ? [`What it said last:\n${said.slice(-3).join("\n\n")}`]
      : []),
  ].join("\n\n");
}
