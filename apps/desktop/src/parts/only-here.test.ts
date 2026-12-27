import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

// Pages ask, report and narrow their lists through the shared parts.
const theirs = ["ConfirmDialog", "Dialog", "ViewMenu", "Toast"];
const source = join(import.meta.dirname, "..");

const own = (code: string) =>
  [...code.matchAll(/import\s+([^;'"]*?)\s+from\s+["']@asmodeus\/ui["']/g)]
    .flatMap(([, names = ""]) =>
      names.includes("*") ? [names] : (names.match(/\w+/g) ?? []),
    )
    .filter((name) => name.includes("*") || theirs.includes(name));

it("finds an import of them", () => {
  expect(
    own('import {\n  Button,\n  Toast as T,\n} from "@asmodeus/ui";'),
  ).toEqual(["Toast"]);
  expect(own('import * as ui from "@asmodeus/ui";')).toEqual(["* as ui"]);
  expect(own('import { SidePanel } from "@asmodeus/ui";')).toEqual([]);
});

it("no page brings its own dialog, menu or undo", () => {
  const files = readdirSync(source, { recursive: true, encoding: "utf8" })
    .filter((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file))
    .filter((file) => !file.startsWith("parts") && file !== "app/Frame.tsx");
  expect(files).toContain("App.tsx");
  for (const file of files) {
    expect(own(readFileSync(join(source, file), "utf8")), file).toEqual([]);
  }
});
