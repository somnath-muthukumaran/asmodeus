import type { RunPart } from "@asmodeus/contracts";
import { describe, expect, test } from "vitest";
import { checkRecipe, looksLikeDatabase } from "./recipe.ts";

const part = (change: Partial<RunPart> = {}): RunPart => ({
  repositoryId: "a",
  kind: "opens",
  start: "serve",
  settings: [],
  ...change,
});
const other = part({ repositoryId: "b" });

describe("a run recipe", () => {
  test.each<[string, RunPart[]]>([
    ["has no parts", []],
    ["a repository that is not there: c", [part({ repositoryId: "c" })]],
    ["two parts for a", [part(), part()]],
    ["a has no command to start", [part({ start: " " })]],
    [
      "a has no command to start",
      [part({ kind: "command", start: undefined as never })],
    ],
    ["http://localhost:{port}", [part({ address: "http://localhost:80" })]],
    [
      "http://localhost:{port}",
      [part({ address: "http://example.com:{port}" })],
    ],
    [
      "needs b, which is not there",
      [part({ needs: [{ repositoryId: "b", setting: "B" }] })],
    ],
    [
      "needs b, which does not stay running",
      [
        part({ needs: [{ repositoryId: "b", setting: "B" }] }),
        part({ repositoryId: "b", kind: "tests_only" }),
      ],
    ],
    [
      "uses the setting X twice",
      [
        part({
          needs: [{ repositoryId: "b", setting: "X" }],
          database: { kind: "sqlite", setting: "X" },
        }),
        other,
      ],
    ],
    ["uses PORT", [part({ database: { kind: "sqlite", setting: "PORT" } })]],
    [
      "cannot be used",
      [part({ database: { kind: "sqlite", setting: "A=B" } })],
    ],
    [
      "app is named with two kinds",
      [
        part({ database: { kind: "sqlite", setting: "X" } }),
        part({
          repositoryId: "b",
          database: { kind: "postgres", setting: "X" },
        }),
      ],
    ],
  ])("is refused: %s", (message, parts) => {
    expect(() => checkRecipe({ parts }, ["a", "b"])).toThrow(message);
  });

  test("may need a part that starts later", () => {
    const parts = [
      part({ needs: [{ repositoryId: "b", setting: "B" }] }),
      part({ repositoryId: "b", needs: [{ repositoryId: "a", setting: "A" }] }),
    ];
    expect(() => checkRecipe({ parts }, ["a", "b"])).not.toThrow();
  });
});

test("knows the address of a database", () => {
  for (const value of [
    "postgres://u:p@db.example.com/app",
    "postgresql+asyncpg://db/app",
    "mysql://db",
    "mariadb://db",
    "mongodb+srv://cluster/app",
    "redis://cache:6379",
    "rediss://cache",
    "sqlserver://db",
    "oracle://db",
    "amqps://queue",
    "jdbc:h2:mem:test",
    '{"url":"POSTGRES://db/app"}',
  ])
    expect(looksLikeDatabase(value), value).toBe(true);
  for (const value of ["https://example.com", "postgres", "sk_test_1"])
    expect(looksLikeDatabase(value), value).toBe(false);
});
