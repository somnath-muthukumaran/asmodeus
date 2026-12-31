import assert from "node:assert/strict";
import { test } from "node:test";
import { isOwn, readForm } from "../lib/form.ts";

const form = (email: string, password: string) => {
  const all = new FormData();
  all.set("email", email);
  all.set("password", password);
  return all;
};

test("an email address is kept in small letters and without spaces", () => {
  assert.deepEqual(readForm(form(" Ada@Example.com ", "a long password")), {
    email: "ada@example.com",
    password: "a long password",
  });
});

test("what is missing or too short is named", () => {
  assert.deepEqual(readForm(new FormData()), { wrong: "email" });
  assert.deepEqual(readForm(form("ada", "a long password")), {
    wrong: "email",
  });
  assert.deepEqual(readForm(form("ada@example.com", "short")), {
    wrong: "password",
  });
});

test("a form of another site is not taken", () => {
  const from = (origin?: string) =>
    new Request("http://localhost:3000/session", {
      headers: { host: "localhost:3000", ...(origin ? { origin } : {}) },
    });
  assert.equal(isOwn(from("http://localhost:3000")), true);
  assert.equal(isOwn(from("http://elsewhere.example")), false);
  assert.equal(isOwn(from("null")), false);
  assert.equal(isOwn(from()), false);
});
