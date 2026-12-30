import type { ByHand, ByHandFile, ByHandTests } from "@asmodeus/contracts";

const nameOf = ({ path }: ByHandFile) => path.slice(path.lastIndexOf("/") + 1);

const list = (names: string[]) => {
  const some = names.length > 4 ? names.slice(0, 3) : names;
  const rest = names.length - some.length;
  const all = rest ? [...some, `${rest} more`] : some;
  return all.length < 2
    ? all.join()
    : `${all.slice(0, -1).join(", ")} and ${all.at(-1)}`;
};
const are = (files: ByHandFile[], one: string, more: string) =>
  `${list(files.map(nameOf))} ${files.length === 1 ? one : more}`;

export const changes = { added: "new", changed: "changed", deleted: "deleted" };

/** What a person starts from when they write to the agent. */
export const noteFrom = (files: ByHandFile[]) =>
  files.length ? `I changed ${list(files.map(nameOf))}. Keep that.` : "";

/** `who` may say yes to a protected file. */
export function warnings(files: ByHandFile[], who: string): string[] {
  const outside = files.filter((one) => one.outside && !one.protected);
  const limited = files.filter((one) => one.protected);
  const said: string[] = [];
  if (outside.length) {
    said.push(
      `${are(outside, "is", "are")} not part of this task. The agent is told, and review looks at it closely.`,
    );
  }
  if (limited.length) {
    said.push(
      `${are(limited, "is a protected file", "are protected files")}. You can hand back, but ${who} before the work goes on.`,
    );
  }
  return said;
}

const count = (n: number) =>
  n === 1 ? "1 test still fails" : `${n} tests still fail`;
/** What fails, also when the output names no test. */
export const failing = (tests: ByHandTests) =>
  tests.failed?.length ? count(tests.failed.length) : "The tests still fail";

export function testLine(tests: ByHandTests | undefined): string {
  if (!tests) return "The tests have not run on your changes yet.";
  if (tests.outcome === "wanted") return "The tests run on your changes…";
  if (tests.outcome === "passed") return "Tests on your changes: all passed";
  if (tests.outcome === "none")
    return tests.happened ?? "There are no tests that could run.";
  return tests.failed?.length
    ? `Tests on your changes: ${tests.failed.length} failed (${list(tests.failed)})`
    : `Tests on your changes: ${tests.happened ?? "failed"}`;
}

export const places: Record<ByHand["where"], string> = {
  terminal: "your terminal",
  editor: "VS Code",
  folder: "its folder",
};

export function since(at: string, now: Date): string {
  const minutes = Math.floor((now.getTime() - Date.parse(at)) / 60_000);
  if (minutes < 1) return "";
  return minutes < 60
    ? ` for ${minutes} min`
    : ` for ${Math.floor(minutes / 60)} h`;
}
