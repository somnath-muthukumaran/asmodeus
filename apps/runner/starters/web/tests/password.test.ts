import assert from "node:assert/strict";
import { test } from "node:test";
import { hashPassword, isPassword } from "../lib/password.ts";

test("only the right password fits, and it is not in the hash", async () => {
  const hash = await hashPassword("correct horse battery");
  assert.equal(await isPassword("correct horse battery", hash), true);
  assert.equal(await isPassword("correct horse batterie", hash), false);
  assert.equal(await isPassword("", ""), false);
  assert.ok(!hash.includes("correct"));
});

test("the same password gives another hash each time", async () => {
  assert.notEqual(
    await hashPassword("the same"),
    await hashPassword("the same"),
  );
});
