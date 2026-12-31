import type {
  Agreement,
  AppDetails,
  FoundCall,
  FoundRun,
  Repository,
  RunPart,
} from "@asmodeus/contracts";
import { listed } from "../../new-app/words.ts";

export const partOf = ({ app }: AppDetails, id: string) =>
  app.runRecipe?.parts.find((one) => one.repositoryId === id);

/** How a repository runs, as it is corrected and sent. */
export function runOf(repository: Repository, part?: RunPart): FoundRun {
  const { build } = repository.commands;
  const { kind = "tests_only", settings = [] } = part ?? {};
  const { install, start, address, readyWhen, database } = part ?? {};
  const test = part?.tests ?? repository.commands.test;
  return {
    kind,
    settings,
    ...(install && { install }),
    ...(build && { build }),
    ...(test && { test }),
    ...(start && { start }),
    ...(address && { address }),
    ...(readyWhen && { readyWhen }),
    ...(database && { database }),
  };
}

export function howItRuns(part?: RunPart) {
  if (part?.start) return `Starts with: ${part.start}`;
  return part?.kind === "tests_only"
    ? "Nothing to start, only tests"
    : "No start command known";
}

/** The first place, and how many more there are. */
export function codeOf({ repositories }: AppDetails) {
  const [first, ...rest] = repositories;
  if (!first) return "No code yet";
  return rest.length ? `${first.place} and ${rest.length} more` : first.place;
}

export const namesOf = ({ repositories }: AppDetails) =>
  listed(repositories.map((one) => one.name));

export function docsOf({ app, repositories }: AppDetails) {
  const holds = repositories.find((one) => one.id === app.docsRepositoryId);
  return holds ? `docs/ in ${holds.name}` : "Only in Asmodeus";
}

export const callOf = (one: Agreement): FoundCall => ({
  caller: one.fromRepositoryId,
  called: one.toRepositoryId,
  kind: one.kind,
  file: one.file,
  names: one.names ?? [],
});

const same = (a: FoundCall, b: FoundCall) =>
  a.caller === b.caller &&
  a.called === b.called &&
  a.kind === b.kind &&
  a.file === b.file;

export type MapChange = {
  id: string;
  what: "new" | "changed" | "gone";
  call: FoundCall;
  /** The agreement that is not in the code any more. */
  agreementId?: string;
};

/** What a new look at the code found that the map of the app does not say. */
export function mapChanges(
  { repositories, agreements }: AppDetails,
  found: FoundCall[],
): MapChange[] {
  const own = (id: string) => repositories.some((one) => one.id === id);
  const known = agreements
    .filter((one) => own(one.fromRepositoryId) && own(one.toRepositoryId))
    .map((one) => ({ agreementId: one.id, call: callOf(one) }));
  const id = ({ caller, called, kind, file }: FoundCall) =>
    [caller, called, kind, file].join(" ");
  const added = found.flatMap((call): MapChange[] => {
    const before = known.find((one) => same(one.call, call));
    if (!before) return [{ id: id(call), what: "new", call }];
    const names = (one: FoundCall) => [...one.names].sort().join(" ");
    return names(before.call) === names(call)
      ? []
      : [{ id: id(call), what: "changed", call }];
  });
  const gone = known
    .filter(({ call }) => !found.some((one) => same(one, call)))
    .map((one): MapChange => ({ id: id(one.call), what: "gone", ...one }));
  return [...added, ...gone];
}

export const changeWords = {
  new: { tone: "good", word: "New" },
  changed: { tone: "neutral", word: "About other names" },
  gone: { tone: "warn", word: "Not in the code any more" },
} as const;
