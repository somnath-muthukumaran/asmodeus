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

describe("the file explains itself", () => {
  type Operation = { summary?: string; description?: string };
  const operations = Object.entries<Record<string, Operation>>(
    api.paths,
  ).flatMap(([path, item]) =>
    Object.entries(item)
      .filter(([method]) => method !== "parameters")
      .map(([method, operation]) => [`${method} ${path}`, operation] as const),
  );
  const commands = operations.filter(([name]) => name.includes("/commands/"));

  it.each(operations)("%s has a summary", (_, operation) => {
    expect(operation.summary).toBeTruthy();
  });

  it.each(commands)(
    "%s says when, what it voids and what twice does",
    (_, { description }) => {
      expect(description).toMatch(/^Allowed when: /);
      expect(description).toMatch(/\nVoids: /);
      expect(description).toMatch(/\nSent twice: /);
    },
  );

  it("has a path for every command", () => {
    const names = commands.map(([name]) =>
      name.replace("post /commands/", "").replaceAll("-", "_"),
    );
    const { CommandName, EventCommand } = api.components.schemas;
    expect(names.sort()).toEqual([...CommandName.enum].sort());
    expect(EventCommand.enum).toEqual(expect.arrayContaining(names));
  });

  it("explains every code of a refusal that is not about the request", () => {
    const { enum: codes, description } = api.components.schemas.ErrorCode;
    for (const code of codes.slice(codes.indexOf("wrong_step"), -1)) {
      expect(description).toContain(`${code}:`);
    }
  });
});

describe("requests that need a person or a job", () => {
  it("are all of them, except the health check and the frame of a drawn screen", () => {
    expect(api.security).toEqual([{ bearer: [] }]);
    const own = Object.entries<Record<string, { security?: unknown }>>(
      api.paths,
    ).flatMap(([path, item]) =>
      Object.values(item)
        .filter((operation) => operation.security)
        .map((operation) => [path, operation.security]),
    );
    const job = [{ bearer: [], jobToken: [] }];
    // Who moves in has the code of the server, and then a token for this move.
    const arrival = [{ moveToken: [] }];
    const both = [{ bearer: [], moveToken: [] }];
    expect(Object.fromEntries(own)).toEqual({
      "/health": [],
      // A browser opens it from an email. It only leads to the app.
      "/open": [],
      // Who signs in has no session yet.
      "/sign-in": [],
      "/sign-in/back": [],
      "/sign-in/code": [],
      "/sign-in/finish": [],
      "/sign-in/link": [],
      // A frame cannot sign in. Its address is the secret.
      "/shown/{key}": [],
      "/arrival": arrival,
      "/arrival/files/{id}": arrival,
      "/arrival/records": arrival,
      "/arrival/finish": both,
      "/departure": both,
      "/departure/files/{id}": both,
      "/departure/records": both,
      "/departure/finish": both,
      "/commands/hand-in": job,
      "/commands/ask": job,
      "/commands/blocked": job,
      "/commands/broke-off": job,
      "/jobs/{id}/renew": job,
      // The instructions of an agent are for its runner alone.
      "/jobs/{id}/material": job,
      "/jobs/{id}/file": job,
      "/jobs/{id}/briefings": job,
      "/jobs/{id}/pictures": job,
      "/jobs/{id}/checkpoints": job,
      "/jobs/{id}/steps": job,
    });
  });
});
