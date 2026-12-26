// Which packages the start commit names, and what the registry says about a new
// one.
import type { Ecosystem } from "./rules.ts";

const dependencies = [
  "dependencies",
  "devDependencies",
  "optionalDependencies",
  "peerDependencies",
];

const json = (text: string) => {
  try {
    return JSON.parse(text);
  } catch {
    return {};
  }
};

const all = (text: string, pattern: RegExp) =>
  [...text.matchAll(pattern)].map((match) => match[1] as string);

/** The files that name packages. */
export const namesPackages = (path: string) =>
  !path.includes("node_modules/") &&
  /(^|\/)(package(-lock)?\.json|pnpm-lock\.yaml|yarn\.lock|requirements[^/]*\.txt|pyproject\.toml|go\.mod|Cargo\.(toml|lock))$/.test(
    path,
  );

export function packagesIn(path: string, text: string): string[] {
  const file = path.split("/").at(-1) as string;
  const of = (kind: Ecosystem, names: string[]) =>
    names.map((n) => `${kind}:${n}`);
  if (file === "package.json")
    return of(
      "npm",
      dependencies.flatMap((part) => Object.keys(json(text)[part] ?? {})),
    );
  if (file === "package-lock.json") {
    const lock = json(text);
    return of("npm", [
      ...Object.keys(lock.packages ?? {}).flatMap((key) =>
        key.split("node_modules/").slice(1).slice(-1),
      ),
      ...Object.keys(lock.dependencies ?? {}),
    ]);
  }
  if (file === "pnpm-lock.yaml")
    return of("npm", all(text, /^ {2}'?\/?((?:@[\w.~-]+\/)?[\w.~-]+)@\d/gm));
  if (file === "yarn.lock")
    return of("npm", all(text, /^"?((?:@[\w.~-]+\/)?[\w.~-]+)@/gm));
  if (file.startsWith("requirements"))
    return of(
      "pypi",
      all(text, /^\s*([A-Za-z0-9][\w.-]*)/gm).map((n) => n.toLowerCase()),
    );
  if (file === "pyproject.toml")
    return of(
      "pypi",
      all(
        text,
        /^\s*"([A-Za-z0-9][\w.-]*)\s*(?:\[[^\]]*\])?\s*(?:[<>=!~;][^"]*)?",?\s*$/gm,
      ).map((n) => n.toLowerCase()),
    );
  if (file === "go.mod")
    return of(
      "go",
      all(text, /^(?:require)?\s+([\w.-]+\.[a-z]+\/[^\s]+)\s+v/gm),
    );
  if (file === "Cargo.lock")
    return of("cargo", all(text, /^name = "([^"]+)"/gm));
  return of("cargo", all(text, /^([\w-]+)\s*=\s*(?:"|\{)/gm));
}

export type Fetch = (
  url: string,
) => Promise<{ ok: boolean; json(): Promise<unknown> }>;

export const unnamed = "Not named by the registry";

/** The version that would be installed, and the licence the registry names. */
export async function lookUp(
  ecosystem: Ecosystem,
  what: string,
  fetching: Fetch = (url) =>
    fetch(url, { signal: AbortSignal.timeout(10_000) }),
): Promise<{ what: string; licence: string }> {
  const match = /^(@?[\w.~-]+(?:\/[\w.~-]+)?)(?:@([\w.+~^-]+))?$/.exec(what);
  if (!match || match[1]?.includes("..")) return { what, licence: unnamed };
  const [, name = "", asked = ""] = match;
  // Only a number is one version. A range or a word means the newest.
  const version = /^v?\d+\.\d+\.\d+/.test(asked) ? asked : "";
  const get = async (url: string) => {
    try {
      const answer = await fetching(url);
      // biome-ignore lint/suspicious/noExplicitAny: an answer of a registry
      return answer.ok ? ((await answer.json()) as any) : undefined;
    } catch {
      return undefined;
    }
  };
  const named = (version: unknown, licence: unknown) => ({
    what:
      typeof version === "string" && version.length < 50
        ? `${name}@${version}`
        : what,
    licence:
      typeof licence === "string" && licence.trim()
        ? licence.trim().slice(0, 100)
        : unnamed,
  });
  if (ecosystem === "npm" && /^(@[\w.~-]+\/)?[\w.~-]+$/.test(name)) {
    const found = await get(
      `https://registry.npmjs.org/${name}/${version || "latest"}`,
    );
    return named(found?.version, found?.license?.type ?? found?.license);
  }
  if (ecosystem === "pypi" && !name.includes("/")) {
    const found = await get(
      `https://pypi.org/pypi/${name}/${version ? `${version}/` : ""}json`,
    );
    const info = found?.info;
    return named(info?.version, info?.license_expression || info?.license);
  }
  if (ecosystem === "cargo" && !name.includes("/")) {
    const found = await get(`https://crates.io/api/v1/crates/${name}`);
    const latest = version || found?.crate?.max_stable_version;
    const one = found?.versions?.find((v: { num: string }) => v.num === latest);
    return named(latest, one?.license);
  }
  return { what, licence: unnamed };
}
