// Pages and folders in words, and the tree that they make.
import {
  agentDefaults,
  type KnowledgeFolderLine,
  type KnowledgeGapLine,
  type KnowledgeTree,
  type PageLine,
} from "@asmodeus/contracts";
import type { Tone, TreeNode } from "@asmodeus/ui";
import { listed } from "../arsenal/skills/words.ts";

export type Show = "all" | "mine" | "look";

const states: Record<PageLine["state"], [Tone, string]> = {
  draft: ["neutral", "Draft"],
  in_review: ["you", "In review"],
  current: ["good", "Current"],
  out_of_date: ["warn", "Out of date"],
  imported: ["warn", "Imported"],
  fixed: ["neutral", "Fixed"],
  replaced: ["neutral", "Replaced"],
  archived: ["neutral", "Archived"],
};
export function stateFlag({ state }: Pick<PageLine, "state">) {
  const [tone, word] = states[state];
  return { tone, word };
}

export const needsLook = ({ state }: Pick<PageLine, "state">) =>
  ["in_review", "out_of_date", "imported"].includes(state);

export const count = (n: number, one: string, more = `${one}s`) =>
  `${n} ${n === 1 ? one : more}`;

export const agentsOf = (keys: string[]) =>
  listed(
    keys.map(
      (key) =>
        `the ${agentDefaults.agents.find((one) => one.key === key)?.name ?? key}`,
    ),
  );

export const searched = ({ count: n, agents }: KnowledgeGapLine) =>
  n ? `${count(n, "search", "searches")} by ${agentsOf(agents)}` : "";

/** The folders from the top down to this one, with it. */
export function above(folders: KnowledgeFolderLine[], id: string | undefined) {
  const out: KnowledgeFolderLine[] = [];
  let at = folders.find((one) => one.id === id);
  while (at && !out.includes(at)) {
    out.unshift(at);
    const { parent } = at;
    at = folders.find((one) => one.id === parent);
  }
  return out;
}

export const placeOf = (folders: KnowledgeFolderLine[], id: string) =>
  above(folders, id)
    .map(({ name }) => name)
    .join(" › ");

export const folderKey = (id: string) => `folder:${id}`;
export const pageKey = (id: string) => `page:${id}`;

/** Where the tree is open before anybody touched it. */
export const openAtFirst = [
  "product",
  "design",
  "architecture",
  "engineering",
  "ideas",
].map(folderKey);

/** Folders that hold nothing of what is wanted are left out. */
export function toNodes(
  { folders, pages }: Pick<KnowledgeTree, "folders" | "pages">,
  wanted: ((page: PageLine) => boolean) | undefined,
): TreeNode[] {
  const fits = wanted ? pages.filter(wanted) : pages;
  type Counted = { node: TreeNode; all: number; look: number };
  const inside = (parent: string | undefined): Counted[] =>
    folders
      .filter((one) => one.parent === parent)
      .map((folder) => {
        const own = fits.filter((page) => page.folder === folder.id);
        const below = inside(folder.id);
        const all = below.reduce((n, one) => n + one.all, own.length);
        const look = below.reduce(
          (n, one) => n + one.look,
          own.filter(needsLook).length,
        );
        const said = `${count(all, "page")}${look ? `, ${look} ${look === 1 ? "needs" : "need"} a look` : ""}`;
        return {
          all,
          look,
          node: {
            id: folderKey(folder.id),
            label: folder.name,
            count: { all, look, said },
            children: [
              ...own.map((page) => ({
                id: pageKey(page.id),
                label: page.title,
                ...(page.state !== "current" && stateFlag(page)),
                ...(page.found && { note: page.found }),
              })),
              ...below.map(({ node }) => node),
            ],
          },
        };
      })
      .filter(({ all }) => !wanted || all > 0);
  return inside(undefined).map(({ node }) => node);
}

export const foldersIn = (nodes: TreeNode[]): string[] =>
  nodes.flatMap((one) =>
    one.children ? [one.id, ...foldersIn(one.children)] : [],
  );
