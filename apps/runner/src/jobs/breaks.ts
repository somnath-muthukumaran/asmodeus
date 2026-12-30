// Finds what a change takes away from the repositories that call this one: a
// field, an address, a message or a column that is gone and that they still
// use. Code compares the agreement before and after, no agent is asked.
import { basename } from "node:path";
import type { Agreement } from "@asmodeus/contracts";
import type { Git } from "./git.ts";

export interface Break {
  /** The repository that still uses it. */
  repositoryId: string;
  file: string;
  names: string[];
}

const mostNames = 20;

/** Words of the description itself, which name nothing of the service. */
const ofOpenapi = new Set(
  `openapi swagger info title version description summary servers url paths components
  schemas parameters responses requestBody requestBodies content schema type format
  properties required items enum allOf anyOf oneOf not nullable example examples default
  minimum maximum minLength maxLength minItems maxItems uniqueItems pattern readOnly
  writeOnly deprecated operationId tags security securitySchemes headers links callbacks
  in name scheme bearerFormat flows scopes additionalProperties discriminator propertyName
  mapping get put post patch delete head options trace const contact license email host
  basePath schemes consumes produces definitions externalDocs explode style`.split(
    /\s+/,
  ),
);

const all = (text: string, ...patterns: RegExp[]) =>
  new Set(
    patterns.flatMap((pattern) =>
      [...text.matchAll(pattern)].map((one) => one[1] as string),
    ),
  );

/** What an agreement offers, by its names. */
export function offered(kind: Agreement["kind"], text: string): Set<string> {
  if (kind === "proto")
    return all(
      text.replace(/\/\/.*$/gm, ""),
      /\b(\w+)\s*=\s*\d+\s*[;[]/g,
      /\b(?:message|service|enum|rpc)\s+(\w+)/g,
    );
  if (kind === "openapi")
    return new Set(
      [
        ...all(
          text,
          /^\s*(?:- )?["']?(\/[^"':\s]*|[A-Za-z_][\w.-]*)["']?\s*:/gm,
          /"([A-Za-z_][\w.-]*)"\s*:/g,
          // A parameter has its name as a value.
          /\bname["']?\s*:\s*["']?([A-Za-z_][\w.-]*)/g,
        ),
      ].filter((name) => !ofOpenapi.has(name)),
    );
  return new Set();
}

/** Tables and columns that new lines of SQL take away. */
export function dropped(text: string): string[] {
  const name = '(?:if\\s+exists\\s+)?["`]?(?:\\w+["`]?\\.["`]?)?(\\w+)["`]?';
  return [
    ...all(
      text,
      new RegExp(`\\bdrop\\s+(?:table|column)\\s+${name}`, "gi"),
      new RegExp(`\\brename\\s+column\\s+${name}\\s+to\\b`, "gi"),
      new RegExp(`\\balter\\s+table\\s+${name}\\s+rename\\s+to\\b`, "gi"),
    ),
  ];
}

/** The same name as other languages write it. An address is cut where it varies. */
export function spellings(name: string): string[] {
  if (name.startsWith("/")) {
    const fixed = (name.split("{")[0] as string).replace(/\/+$/, "");
    return fixed.length > 1 ? [fixed] : [];
  }
  const camel = name.replace(/[_-]+([a-zA-Z0-9])/g, (_, one: string) =>
    one.toUpperCase(),
  );
  const pascal = camel.charAt(0).toUpperCase() + camel.slice(1);
  const snake = name
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .replaceAll("-", "_")
    .toLowerCase();
  return [...new Set([name, camel, pascal, snake])];
}

export async function findBreaks(options: {
  git: Pick<Git, "read" | "changes" | "uses">;
  agreements: Agreement[];
  /** The repository that was changed, before and after. */
  own: { id: string; base: string; commit: string };
  /** The commits of the others that it works with. */
  others: { id: string; commit: string }[];
}): Promise<Break[]> {
  const { git, own } = options;
  const about = options.agreements.filter(
    (one) => one.toRepositoryId === own.id && one.fromRepositoryId !== own.id,
  );
  if (!about.length || own.base === own.commit) return [];
  const changed = await git.changes(own.id, own.base, own.commit);
  if (!changed.length) return [];
  const now = async (path: string) =>
    (await git.read(own.id, own.commit, path)) ?? "";
  let gone: string[] | undefined;
  /** What new SQL takes away. An old file with it was there before. */
  const goneFromTables = async () => {
    if (gone) return gone;
    gone = [];
    for (const { path, how } of changed)
      if (how !== "deleted" && /\.(sql|py|rb|js|ts|go|java|kt)$/.test(path)) {
        const before = new Set(
          dropped((await git.read(own.id, own.base, path)) ?? ""),
        );
        gone.push(...dropped(await now(path)).filter((n) => !before.has(n)));
      }
    return gone;
  };

  const found: Break[] = [];
  for (const { kind, file, names = [], fromRepositoryId } of about) {
    const other = options.others.find((one) => one.id === fromRepositoryId);
    if (!other) continue;
    let away: string[] = [];
    if (kind === "shared_table") away = await goneFromTables();
    else if (kind === "events") {
      for (const name of names)
        if (
          (await git.uses(own.id, own.base, [name])) &&
          !(await git.uses(own.id, own.commit, [name]))
        )
          away.push(name);
    } else if (changed.some((one) => one.path === file)) {
      const after = offered(kind, await now(file));
      const before = (await git.read(own.id, own.base, file)) ?? "";
      away = [...offered(kind, before)].filter((name) => !after.has(name));
    }
    const used: string[] = [];
    for (const name of new Set(away)) {
      if (used.length === mostNames) break;
      const ways = spellings(name);
      // A copy of the agreement is no use of it.
      if (
        ways.length &&
        (await git.uses(other.id, other.commit, ways, basename(file)))
      )
        used.push(name);
    }
    if (used.length)
      found.push({ repositoryId: fromRepositoryId, file, names: used });
  }
  return found;
}

/** What a person and the reviewers are told about it. */
export const saysBreak = (one: Break, name: string) =>
  `${name} still uses ${one.names.map((n) => `“${n}”`).join(", ")} from ${one.file}, and this change takes ${one.names.length === 1 ? "it" : "them"} away. Until ${name} is changed too, that part of it stops working.`;
