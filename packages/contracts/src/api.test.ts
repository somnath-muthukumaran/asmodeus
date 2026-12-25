import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

const api = parse(
  readFileSync(new URL("../openapi.yaml", import.meta.url), "utf8"),
);

/** The names of all properties anywhere inside a schema. */
function properties(node: unknown, seen = new Set<string>()): string[] {
  if (typeof node !== "object" || node === null) return [];
  return Object.entries(node).flatMap(([key, value]) => {
    if (key === "$ref") {
      if (seen.has(value)) return [];
      seen.add(value);
      const path = (value as string).replace("#/", "").split("/");
      return properties(
        path.reduce((found, part) => found[part], api),
        seen,
      );
    }
    const own = key === "properties" ? Object.keys(value as object) : [];
    return [...own, ...properties(value, seen)];
  });
}

const bodies = Object.entries<Record<string, { requestBody?: unknown }>>(
  api.paths,
).flatMap(([path, item]) =>
  Object.entries(item)
    .filter(([, operation]) => operation.requestBody)
    .map(([method, operation]) => [`${method} ${path}`, operation.requestBody]),
);

describe("requests", () => {
  it("are found, with the properties behind their references", () => {
    expect(bodies.length).toBeGreaterThan(5);
    expect(bodies.flatMap(([, body]) => properties(body))).toContain("title");
  });

  it.each(bodies)("%s cannot set a state", (_, body) => {
    const names = properties(body);
    expect(names).not.toContain("state");
    expect(names).not.toContain("to");
  });

  it("has no path for a state", () => {
    for (const path of Object.keys(api.paths)) {
      expect(path).not.toMatch(/\/state$/);
    }
  });
});
