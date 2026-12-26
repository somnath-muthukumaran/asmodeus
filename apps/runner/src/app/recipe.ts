// What has to hold for a run recipe before anything is started.
import type { RunPart, RunRecipe } from "@asmodeus/contracts";

const local = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\]):\{port\}(\/|$)/;

export function checkRecipe(recipe: RunRecipe, repositories: string[]): void {
  const no = (message: string) => {
    throw new Error(message);
  };
  const parts = new Map<string, RunPart>();
  const databases = new Map<string, string>();
  if (recipe.parts.length === 0) no("The recipe has no parts.");
  for (const part of recipe.parts) {
    const name = part.repositoryId;
    if (!repositories.includes(name))
      no(`The recipe names a repository that is not there: ${name}.`);
    if (parts.has(name)) no(`The recipe has two parts for ${name}.`);
    parts.set(name, part);
  }
  for (const part of recipe.parts) {
    const name = part.repositoryId;
    if (part.kind !== "tests_only" && !part.start?.trim())
      no(`The part ${name} has no command to start.`);
    if (part.address && !local.test(part.address))
      no(`The address of ${name} has to be like http://localhost:{port}.`);
    const used = new Set<string>();
    const use = (setting: string) => {
      if (!/^[A-Za-z_]\w*$/.test(setting))
        no(`The part ${name} has a setting with a name that cannot be used.`);
      if (setting === "PORT")
        no(`The part ${name} uses PORT, which is always its own port.`);
      if (used.has(setting))
        no(`The part ${name} uses the setting ${setting} twice.`);
      used.add(setting);
    };
    for (const need of part.needs ?? []) {
      const other = parts.get(need.repositoryId);
      if (!other)
        no(`The part ${name} needs ${need.repositoryId}, which is not there.`);
      else if (other.kind !== "opens")
        no(
          `The part ${name} needs ${need.repositoryId}, which does not stay running.`,
        );
      use(need.setting);
    }
    if (part.database) {
      use(part.database.setting);
      const { kind, name: shared = "app" } = part.database;
      if ((databases.get(shared) ?? kind) !== kind)
        no(`The database ${shared} is named with two kinds.`);
      databases.set(shared, kind);
    }
  }
}

const address =
  /\b(postgres|postgresql|mysql|mariadb|mongodb|redis|rediss|sqlserver|oracle|amqps?)(\+[\w-]+)?:\/\/|\bjdbc:/i;

/** Says whether a value looks like the address of a database or a queue. */
export const looksLikeDatabase = (value: string) => address.test(value);
