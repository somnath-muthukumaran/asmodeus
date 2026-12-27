import { spawn } from "node:child_process";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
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

const main = fileURLToPath(new URL("./main.ts", import.meta.url));
const secret = "s".repeat(43);

function started(line: string) {
  const child = spawn(process.execPath, [main, "--app"], {
    stdio: ["pipe", "pipe", "pipe"],
  });
  let problem = "";
  child.stderr.on("data", (data) => {
    problem += data;
  });
  child.stdin.on("error", () => {});
  child.stdin.write(`${line}\n`);
  return { child, ended: once(child, "close"), problem: () => problem };
}

test("the app starts it with a secret, and it ends with the app", async () => {
  const line = { secret, server: "http://127.0.0.1:1" };
  const { child, ended } = started(JSON.stringify(line));
  const [said] = await once(child.stdout, "data");
  const at = /http:\/\/127\.0\.0\.1:\d+/.exec(String(said))?.[0] as string;
  const ask = async (authorization?: string) =>
    (await fetch(at, { headers: authorization ? { authorization } : {} }))
      .status;
  expect(await ask()).toBe(401);
  expect(await ask(`Bearer ${"x".repeat(43)}`)).toBe(401);
  expect(await ask(`Bearer ${secret}`)).toBe(200);
  child.stdin.end();
  expect((await ended)[0]).toBe(0);
});

test("it does not start without a proper line, and does not repeat it", async () => {
  for (const line of ["", `not json ${secret}`, `{"secret":"${secret}"}`]) {
    const { ended, problem } = started(line);
    expect((await ended)[0]).toBe(1);
    expect(problem()).toContain("first line");
    expect(problem()).not.toContain(secret);
  }
});
