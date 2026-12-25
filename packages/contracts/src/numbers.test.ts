import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { validator } from "./schema.ts";

const cases: Record<string, { good: string[]; bad: string[] }> = JSON.parse(
  readFileSync(new URL("../testdata/numbers.json", import.meta.url), "utf8"),
);

describe.each(Object.entries(cases))("%s", (schema, { good, bad }) => {
  const validate = validator(schema);

  it.each(good)("takes %j", (text) => {
    expect(validate(text)).toBe(true);
  });

  it.each(bad)("refuses %j", (text) => {
    expect(validate(text)).toBe(false);
  });
});
