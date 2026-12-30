import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Agreement } from "@asmodeus/contracts";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type Files, repository, run, write } from "../connect/testing.ts";
import {
  dropped,
  findBreaks,
  offered,
  saysBreak,
  spellings,
} from "./breaks.ts";
import { createGit } from "./git.ts";

let root: string;
beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), "breaks-")));
});
afterEach(() => rm(root, { recursive: true, force: true }));

async function change(
  agreement: Partial<Agreement>,
  before: Files,
  after: Files,
  caller: Files,
) {
  const git = createGit({ data: join(root, "data") });
  const source = (id: string) => ({
    id,
    place: join(root, id),
    mainBranch: "main",
    protectedFiles: [],
  });
  const api = await repository(join(root, "api"), before);
  await repository(join(root, "web"), caller);
  const base = await git.main(source("api"));
  await write(api, after);
  run(api, "add", "-A");
  run(api, "commit", "-qm", "two");
  const commit = await git.main(source("api"));
  return findBreaks({
    git,
    agreements: [
      {
        fromRepositoryId: "web",
        toRepositoryId: "api",
        kind: "openapi",
        file: "openapi.yaml",
        ...agreement,
      } as Agreement,
    ],
    own: { id: "api", base, commit },
    others: [{ id: "web", commit: await git.main(source("web")) }],
  });
}

const openapi = (field: string, path = "/orders") => `openapi: 3.1.0
paths:
  ${path}:
    get: { description: All }
components:
  schemas:
    Order:
      type: object
      properties:
        ${field}: { type: integer }
        note: { type: string }
`;

describe("what a change takes away from a caller", () => {
  it("finds a renamed field that is still read, also as another language writes it", async () => {
    const found = await change(
      {},
      { "openapi.yaml": openapi("total_amount") },
      { "openapi.yaml": openapi("sum") },
      { "a.ts": "show(order.totalAmount);\n" },
    );
    expect(found).toEqual([
      { repositoryId: "web", file: "openapi.yaml", names: ["total_amount"] },
    ]);
    expect(saysBreak(found[0] as never, "web")).toBe(
      "web still uses “total_amount” from openapi.yaml, and this change takes it away. Until web is changed too, that part of it stops working.",
    );
  });

  it("finds an address that is gone", async () => {
    expect(
      await change(
        {},
        { "openapi.yaml": openapi("sum", "/orders/{id}") },
        { "openapi.yaml": openapi("sum", "/purchases/{id}") },
        { "a.ts": 'fetch("/orders/" + id);\n' },
      ),
    ).toMatchObject([{ names: ["/orders/{id}"] }]);
  });

  it("says nothing of what nobody uses, what was added, and a copy of the agreement", async () => {
    expect(
      await change(
        {},
        { "openapi.yaml": openapi("total") },
        { "openapi.yaml": `${openapi("sum")}        more: {}\n` },
        {
          "a.ts": "show(order.note, subtotal);\n",
          "README.md": "The total\n",
          "docs/openapi.yaml": openapi("total"),
        },
      ),
    ).toEqual([]);
  });

  it("finds a message that is not sent any more", async () => {
    expect(
      await change(
        { kind: "events", file: "bus.js", names: ["order.paid", "order.sent"] },
        { "bus.js": 'publish("order.paid"); publish("order.sent");\n' },
        { "bus.js": 'publish("order.settled"); publish("order.sent");\n' },
        { "a.py": 'on("order.paid")\non("order.sent")\n' },
      ),
    ).toMatchObject([{ names: ["order.paid"] }]);
  });

  it("finds a column that a new migration drops", async () => {
    expect(
      await change(
        { kind: "shared_table", file: "1.sql", names: ["orders"] },
        { "1.sql": "create table orders (id int, total int);\n" },
        { "2.sql": "ALTER TABLE orders RENAME COLUMN total TO amount;\n" },
        { "r.py": 'db.run("select total from orders")\n' },
      ),
    ).toMatchObject([{ names: ["total"] }]);
  });
});

describe("reading an agreement", () => {
  it("knows the names of a proto and of JSON", () => {
    expect(
      [
        ...offered(
          "proto",
          "service Users { rpc Get(Id) returns (User); }\nmessage User { string first_name = 1; // old = 2;\n int32 age = 3 [deprecated=true]; }",
        ),
      ].sort(),
    ).toEqual(["Get", "User", "Users", "age", "first_name"]);
    expect([
      ...offered(
        "openapi",
        '{"paths": {"/a": {"get": {}}}, "components": {"schemas": {"A": {"properties": {"b": {"type": "string"}}}}}}',
      ),
    ]).toEqual(expect.arrayContaining(["A", "b"]));
  });
  it("knows what SQL drops and how names are written", () => {
    expect(
      dropped(
        'drop table if exists "public"."a"; alter table b drop column c;',
      ),
    ).toEqual(["a", "c"]);
    expect(spellings("total-amount")).toEqual([
      "total-amount",
      "totalAmount",
      "TotalAmount",
      "total_amount",
    ]);
  });
});
