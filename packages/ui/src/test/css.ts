import { readdirSync } from "node:fs";
import { join } from "node:path";

export const source = join(import.meta.dirname, "..");

/** All stylesheets, as paths from `src`. */
export function cssFiles(): string[] {
  return readdirSync(source, { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith(".css"))
    .sort();
}

export type Rule = {
  /** The at-rule around it, if any. */
  at: string | undefined;
  selector: string;
  declarations: [string, string][];
};

/** Enough CSS reading for our own stylesheets: one level of at-rules. */
export function rulesOf(css: string): Rule[] {
  const rules: Rule[] = [];
  const open: string[] = [];
  let text = "";
  for (const char of css.replace(/\/\*[\s\S]*?\*\//g, "")) {
    if (char === "{") {
      const end = text.lastIndexOf(";");
      open.push(
        text
          .slice(end + 1)
          .replace(/\s+/g, " ")
          .trim(),
      );
      text = "";
    } else if (char === "}") {
      const selector = open.pop() ?? "";
      const declarations = text
        .split(";")
        .filter((line) => line.includes(":"))
        .map((line): [string, string] => {
          const colon = line.indexOf(":");
          return [
            line.slice(0, colon).trim(),
            line
              .slice(colon + 1)
              .replace(/\s+/g, " ")
              .trim(),
          ];
        });
      if (declarations.length) {
        rules.push({ at: open[0], selector, declarations });
      }
      text = "";
    } else text += char;
  }
  return rules;
}
