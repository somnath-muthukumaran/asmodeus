import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { openCodePrices } from "./prices.ts";

/** A program that answers like OpenCode, whose list grows after its start. */
async function pretend(rest = "") {
  const dir = await mkdtemp(join(tmpdir(), "prices-"));
  const path = join(dir, "opencode");
  await writeFile(
    path,
    `#!${process.execPath}
const { createServer } = require("node:http");
const { writeFileSync } = require("node:fs");
const auth = "Basic " + Buffer.from("opencode:" + process.env.OPENCODE_SERVER_PASSWORD).toString("base64");
const model = (id, input, output, read) => ({ id, providerID: "go", cost: [{ input, output, cache: { read, write: 0 } }, { input: 9, output: 9 }] });
const lists = [[], [model("flash", 0.1, 0.2, 0)], [model("flash", 0.15, 0.6, 0.003), model("free", 0, 0, 0)]];
writeFileSync(${JSON.stringify(join(dir, "seen"))}, JSON.stringify([process.argv.slice(2), process.env]));
${rest}
const server = createServer((request, response) => {
  if (request.headers.authorization !== auth) { response.statusCode = 401; return response.end("{}"); }
  response.end(JSON.stringify({ data: lists.length > 1 ? lists.shift() : lists[0] }));
});
server.listen(0, "127.0.0.1", () => console.log(JSON.stringify({ url: "http://127.0.0.1:" + server.address().port })));
process.stdin.on("end", () => { writeFileSync(${JSON.stringify(join(dir, "ended"))}, ""); process.exit(0); }).resume();
`,
    { mode: 0o755 },
  );
  return { dir, path };
}

const env = { ...process.env, SOME_API_KEY: "made-up" };

it("reads the prices that OpenCode names, once its list is complete", async () => {
  const { dir, path } = await pretend();
  const prices = await openCodePrices(path, ["go/flash", "go/free"], {
    env,
    limit: 10_000,
  });
  // A price of 0 is not known.
  expect([...prices]).toEqual([
    ["go/flash", { input: 0.15, output: 0.6, cacheRead: 0.003 }],
  ]);
  // It ended, and got nothing of the environment that it does not need.
  await readFile(join(dir, "ended"));
  const [args, had] = JSON.parse(await readFile(join(dir, "seen"), "utf8"));
  expect(args).toContain("--stdio");
  expect(had.SOME_API_KEY).toBeUndefined();
});

it("knows no price when the tool names none in time or does not start", async () => {
  const slow = await pretend();
  const missing = await openCodePrices(slow.path, ["go/flash", "go/gone"], {
    env,
    limit: 1500,
  });
  // What was named until then counts.
  expect([...missing.keys()]).toEqual(["go/flash"]);
  await readFile(join(slow.dir, "ended"));

  const broken = await pretend("process.exit(1);");
  for (const path of [broken.path, join(broken.dir, "none")])
    expect(
      (await openCodePrices(path, ["go/flash"], { env, limit: 1500 })).size,
    ).toBe(0);
});
