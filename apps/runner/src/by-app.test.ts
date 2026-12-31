import { PassThrough } from "node:stream";
import { expect, test, vi } from "vitest";
import { startedByApp } from "./by-app.ts";

test("the keys of an app come after the first line, and only as keys", async () => {
  const input = new PassThrough();
  const gone = vi.fn();
  const first = { secret: "a".repeat(32), server: "http://127.0.0.1:4000" };
  input.write(`${JSON.stringify(first)}\n`);
  const app = await startedByApp(input, gone);
  expect(app.keys("shop")).toEqual([]);
  const say = async (line: unknown) => {
    input.write(`${typeof line === "string" ? line : JSON.stringify(line)}\n`);
    await new Promise((done) => setImmediate(done));
  };
  await say("no JSON");
  await say({ keys: { app: "shop", values: "all" } });
  expect(app.keys("shop")).toEqual([]);
  const values = [
    { name: "PAY_KEY", value: "one", host: "api.example.com" },
    { name: "NOTE", value: "two" },
    { name: "BAD", value: "three", host: "127.0.0.1" },
    { name: "WORSE", value: "four", host: "example.com:443@evil.test" },
    { name: 5, value: "five" },
    null,
  ];
  await say({ keys: { app: "shop", values } });
  expect(app.keys("shop")).toEqual([
    { name: "PAY_KEY", value: "one", host: "api.example.com" },
    { name: "NOTE", value: "two" },
    { name: "BAD", value: "three" },
    { name: "WORSE", value: "four" },
  ]);
  expect(app.keys("other")).toEqual([]);
  await say({ keys: { app: "shop", values: [] } });
  expect(app.keys("shop")).toEqual([]);
  input.end();
  await vi.waitFor(() => expect(gone).toHaveBeenCalled());
});
