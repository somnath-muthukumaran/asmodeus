import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, expect, test } from "vitest";
import { createRunnerServer } from "./server.ts";

const server = createRunnerServer();
let url = "";

beforeAll(async () => {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => {
  server.close();
});

test("GET / says that the runner is running", async () => {
  const response = await fetch(`${url}/`);
  expect(response.status).toBe(200);
  expect(response.headers.get("content-type")).toContain("text/plain");
  expect(await response.text()).toBe("Asmodeus runner is running.");
});

test("other paths are not found", async () => {
  const response = await fetch(`${url}/missing`);
  expect(response.status).toBe(404);
});
