// What has to be on this computer for a new product, and the starter for web apps.
import type { MissingTool } from "@asmodeus/contracts";
import { hasDocker } from "../app/database.ts";
import type { Computer, ToolName } from "../computer.ts";
import { missingOf } from "./detect.ts";
import type { Recipe } from "./recipes.ts";

export const starterTechnology = "Next.js with PostgreSQL";
export const starterNeeds = ["node", "docker"];
/** It runs its TypeScript as it is, which older ones cannot. */
const starterNode = "22.18";

/** Other words for the same, as a model or a person may write them. */
const words: Record<ToolName, RegExp> = {
  node: /^(node(\.?js)?|npm|npx|pnpm|yarn|typescript)$/,
  python: /^(python3?|pip3?|uv|poetry)$/,
  go: /^(go|golang)$/,
  rust: /^(rust|cargo|rustc|rustup)$/,
  java: /^(java|jdk|openjdk|gradle|maven|kotlin)$/,
  ruby: /^(ruby|bundler|rails)$/,
  php: /^php$/,
  composer: /^composer$/,
  elixir: /^(elixir|mix)$/,
  dotnet: /^(\.?net|dotnet)$/,
  swift: /^swift$/,
  docker: /^(docker|postgres(ql)?)$/,
};
/** These come with the computer, with a package, or with the app itself. */
const always = /^(git|sqlite3?|make|a? ?(web )?browser|terminal|shell|bash)$/;

const plain = (need: string) =>
  need
    .toLowerCase()
    .replace(/[\s@]+v?\d[\d.x+]*$/, "")
    .trim();
const toolOf = (need: string) =>
  (Object.keys(words) as ToolName[]).find((one) =>
    words[one].test(plain(need)),
  );

/** What nobody here knows how to look for. */
export const cannotCheck = (needs: string[]) =>
  needs.filter((need) => !toolOf(need) && !always.test(plain(need)));

/** What is not on this computer, or too old, or does not run. */
export async function missingFor(
  one: { needs: string[]; starter: boolean },
  computer: Computer,
  env: NodeJS.ProcessEnv,
): Promise<MissingTool[]> {
  const tools = [...new Set(one.needs.flatMap((need) => toolOf(need) ?? []))];
  const needs: Recipe["needs"] = tools.map((tool) =>
    tool === "node" && one.starter ? { tool, version: starterNode } : { tool },
  );
  const missing = missingOf(needs, computer);
  if (tools.includes("docker") && computer.docker && !(await hasDocker(env)))
    missing.push({ name: "A running Docker" });
  return missing;
}
