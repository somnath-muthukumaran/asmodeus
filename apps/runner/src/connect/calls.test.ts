import { rm } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { findCalls } from "./calls.ts";
import { type Files, repository, run, temporary } from "./testing.ts";

vi.setConfig({ testTimeout: 60_000 });

let root: string;
beforeEach(async () => {
  root = await temporary();
});
afterEach(() => rm(root, { recursive: true, force: true }));

async function calls(all: Record<string, Files>) {
  const found = [];
  for (const [name, files] of Object.entries(all)) {
    const place = await repository(join(root, name), files);
    found.push({
      key: name,
      name,
      place,
      commit: run(place, "rev-parse", "HEAD"),
    });
  }
  return findCalls(found);
}

const openapi = `openapi: 3.1.0
paths:
  /invoices:
    get: {}
  /invoices/{id}/payments:
    post: {}
  /refunds:
    post: {}
`;

test("finds a described web address and the messages of a service", async () => {
  expect(
    await calls({
      "billing-service": {
        "openapi.yaml": openapi,
        "main.go":
          'bus.Publish("invoice.paid", x)\nbus.Publish("invoice.sent", y)\n',
      },
      "partner-onboarding": {
        "src/api.ts":
          'const base = process.env.BILLING_SERVICE_URL;\nfetch(base + "/invoices");\n',
      },
      notifications: {
        "App.java":
          '@KafkaListener(topics = "invoice.paid")\n@KafkaListener(topics = "invoice.sent")\n',
      },
    }),
  ).toEqual([
    {
      caller: "partner-onboarding",
      called: "billing-service",
      kind: "openapi",
      file: "openapi.yaml",
      names: [],
    },
    {
      caller: "notifications",
      called: "billing-service",
      kind: "events",
      file: "main.go",
      names: ["invoice.paid", "invoice.sent"],
    },
  ]);
});

test("finds the one that answers when both keep the proto", async () => {
  const proto = { "api/users.proto": "service Users {\n}\n" };
  expect(
    await calls({
      web: { ...proto, "web.py": "stub = users.UsersStub(channel)\n" },
      users: { ...proto, "main.go": "pb.RegisterUsersServer(s, &server{})\n" },
    }),
  ).toEqual([
    {
      caller: "web",
      called: "users",
      kind: "proto",
      file: "api/users.proto",
      names: ["Users"],
    },
  ]);
});

test("finds a table that another one made", async () => {
  expect(
    await calls({
      shop: {
        "db/1.sql": "CREATE TABLE IF NOT EXISTS public.orders (\n id int);\n",
      },
      reports: { "r.py": 'db.run("select count(*) from orders")\n' },
    }),
  ).toEqual([
    {
      caller: "reports",
      called: "shop",
      kind: "shared_table",
      file: "db/1.sql",
      names: ["orders"],
    },
  ]);
});

test("does not guess from little", async () => {
  expect(
    await calls({
      // The same common address, words that look like messages, own tables.
      one: {
        "openapi.yaml": openapi,
        "a.js": 'import x from "y";\nemit("change");\nsend("file.json");\n',
        "s.sql": "create table users (id int);\n",
      },
      two: {
        "b.js":
          'go("/invoices");\ngo("/refunds-old");\non("change", f);\non("file.json", f);\n',
        "s.sql": "create table users (id int);\nselect * from users;\n",
        "b.test.js": 'fetch("/refunds");\n',
      },
    }),
  ).toEqual([]);
});

test("reads only what is saved, and no file with secrets", async () => {
  const place = await repository(join(root, "a"), { "openapi.yaml": openapi });
  const other = await repository(join(root, "b"), {
    ".env": 'A_URL="http://a/invoices"\nB="/refunds"\n',
  });
  expect(
    await findCalls([
      { key: "a", name: "a", place, commit: run(place, "rev-parse", "HEAD") },
      {
        key: "b",
        name: "b",
        place: other,
        commit: run(other, "rev-parse", "HEAD"),
      },
      { key: "c", name: "c", place: join(root, "none") },
    ]),
  ).toEqual([]);
});
