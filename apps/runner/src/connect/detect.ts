// What code reads about one repository from its files: languages, how it runs,
// and what it needs. No model, and nothing of the repository is run.
import type {
  FoundRepository,
  FoundRun,
  MissingTool,
} from "@asmodeus/contracts";
import type { Computer, ToolName } from "../computer.ts";
import { findRecipe, type Recipe } from "./recipes.ts";

export interface Files {
  /** Every file, by its path from the root. */
  paths: string[];
  read(path: string): Promise<string | undefined>;
}

export type Detected = Pick<
  FoundRepository,
  "languages" | "run" | "hasTests" | "hasRules" | "rules" | "missing"
>;

const others =
  /(^|\/)(node_modules|vendor|target|dist|build|\.venv|venv|third_party)\//;
const testFile =
  /(^|\/)(tests?|spec|__tests__)\/|(\.|_)(test|spec)\.\w+$|_test\.(go|py|rb|exs)$|(^|\/)test_[^/]*\.py$|Tests?\.(java|kt|cs|php|swift)$/i;
const code =
  /\.(ts|tsx|vue|svelte|js|jsx|mjs|cjs|py|go|rs|java|kt|rb|php|cs|ex|exs|swift)$/i;

const extensions: [string, RegExp, RegExp?][] = [
  ["TypeScript", /(?<!\.d)\.(ts|tsx)$/],
  ["JavaScript", /\.(js|jsx|mjs|cjs)$/],
  ["Go", /\.go$/, /(^|\/)go\.mod$/],
  ["Python", /\.py$/, /(^|\/)(pyproject\.toml|setup\.py|requirements\.txt)$/],
  ["Rust", /\.rs$/, /(^|\/)Cargo\.toml$/],
  ["Java", /\.java$/, /(^|\/)(pom\.xml|build\.gradle(\.kts)?)$/],
  ["Kotlin", /\.kt$/],
  ["Ruby", /\.rb$/, /(^|\/)(Gemfile|[^/]+\.gemspec)$/],
  ["PHP", /\.php$/, /(^|\/)composer\.json$/],
  ["C#", /\.cs$/, /\.(csproj|sln)$/],
  ["Elixir", /\.exs?$/, /(^|\/)mix\.exs$/],
  ["Swift", /\.swift$/, /(^|\/)Package\.swift$/],
];

export function languagesOf(paths: string[]): string[] {
  const own = paths.filter((p) => !others.test(p));
  // A page of Vue or Svelte counts as what the rest is written in.
  const script = own.some((p) => /(?<!\.d)\.tsx?$/.test(p)) ? ".ts" : ".js";
  const sources = own
    .filter((p) => code.test(p))
    .map((p) => p.replace(/\.(vue|svelte)$/, script));
  const count = (is: RegExp) => sources.filter((p) => is.test(p)).length;
  const found = extensions.flatMap(([name, is, manifest]) => {
    const n = count(is);
    // A few files of another language, such as a settings file, do not count.
    const counts =
      n > 0 &&
      (n >= sources.length * 0.1 || own.some((p) => manifest?.test(p)));
    return counts ? [{ name, n }] : [];
  });
  // Beside TypeScript, the files in JavaScript are settings.
  const typed = found.find((one) => one.name === "TypeScript");
  return found
    .filter((one) => !(typed && one.name === "JavaScript" && one.n < typed.n))
    .sort((a, b) => b.n - a.n)
    .map((one) => one.name);
}

const install: Record<ToolName, [string, string, string]> = {
  node: ["Node.js", "node", "nodejs npm"],
  python: ["Python", "python", "python3 python3-venv"],
  go: ["Go", "go", "golang"],
  rust: ["Rust", "rust", "cargo"],
  java: ["Java", "openjdk@21", "openjdk-21-jdk"],
  ruby: ["Ruby", "ruby", "ruby-full"],
  php: ["PHP", "php", "php"],
  composer: ["Composer", "composer", "composer"],
  elixir: ["Elixir", "elixir", "elixir"],
  dotnet: [".NET", "dotnet", "dotnet-sdk-8.0"],
  swift: ["Swift", "swift", "swiftlang"],
  docker: ["Docker", "docker", "docker.io"],
};

const older = (have: string, want: string) =>
  have.localeCompare(want, undefined, { numeric: true }) < 0;

/** The tools that the recipe needs and that are not here, or too old. */
export function missingOf(
  needs: Recipe["needs"],
  computer: Computer,
  platform: NodeJS.Platform = process.platform,
): MissingTool[] {
  return needs.flatMap(({ tool, version }) => {
    const found = computer[tool];
    if (found && !(version && older(found.version, version))) return [];
    const [name, brew, apt] = install[tool];
    const major = version?.split(".")[0];
    const wanted = tool === "java" ? (major ?? "21") : version;
    const formula =
      major && tool === "java"
        ? `openjdk@${major}`
        : major && tool === "node"
          ? `node@${major}`
          : brew;
    return [
      {
        name: wanted ? `${name} ${wanted}` : name,
        command:
          platform === "darwin"
            ? `brew install ${formula}`
            : `sudo apt install ${major && tool === "java" ? `openjdk-${major}-jdk` : apt}`,
      },
    ];
  });
}

/** Names of settings in the example files. Values are never taken over. */
export async function settingsOf(files: Files) {
  const names = new Set<string>();
  const example =
    /(^|\/)\.env(\.\w+)?\.(example|sample|template|dist)$|(^|\/)\.env\.(example|sample|template)$/;
  for (const path of files.paths.filter(
    (p) => example.test(p) && !others.test(p),
  )) {
    if (path.split("/").length > 3) continue;
    const text = (await files.read(path)) ?? "";
    for (const [, name] of text.matchAll(
      /^\s*(?:export\s+)?([A-Za-z_]\w*)\s*=/gm,
    ))
      if (name && name !== "PORT") names.add(name);
  }
  return [...names].slice(0, 50);
}

/** A short text of rules, from facts only. */
function rulesFor(languages: string[], recipe: Recipe, tests: string[]) {
  const { plain } = recipe;
  const commands = (
    [
      ["Install", plain.install],
      ["Build", plain.build],
      ["Test", plain.test],
      ["Start", plain.start],
    ] as const
  ).filter(([, command]) => command);
  const folders = [
    ...new Set(tests.map((p) => (p.includes("/") ? `${p.split("/")[0]}/` : p))),
  ];
  return [
    "# Rules for agents",
    ...(languages.length
      ? ["", "## Languages", "", ...languages.map((l) => `- ${l}`)]
      : []),
    ...(commands.length
      ? ["", "## Commands", "", ...commands.map(([n, c]) => `- ${n}: \`${c}\``)]
      : []),
    ...(folders.length
      ? [
          "",
          "## Tests",
          "",
          `Tests are in ${folders
            .slice(0, 5)
            .map((f) => `\`${f}\``)
            .join(", ")}.`,
        ]
      : []),
    "",
  ].join("\n");
}

export async function detect(
  files: Files,
  computer: Computer,
): Promise<Detected> {
  const paths = files.paths.filter((p) => !others.test(p));
  const settings = await settingsOf(files);
  const recipe = await findRecipe({ paths, read: files.read }, settings);
  const tests = paths.filter((p) => testFile.test(p) && code.test(p));
  let languages = languagesOf(paths);
  const java = recipe.needs.find((n) => n.tool === "java");
  if (java)
    languages = languages.map((l) =>
      l === "Java" ? `Java ${java.version ?? "21"}` : l,
    );
  const run: FoundRun = recipe.run;
  const hasRules = files.paths.includes("AGENTS.md");
  return {
    languages,
    // The app fills in the address of the database itself.
    run: {
      ...run,
      settings: settings.filter((name) => name !== run.database?.setting),
    },
    hasTests: tests.length > 0 || Boolean(run.test),
    hasRules,
    ...(hasRules ? {} : { rules: rulesFor(languages, recipe, tests) }),
    missing: missingOf(recipe.needs, computer),
  };
}
