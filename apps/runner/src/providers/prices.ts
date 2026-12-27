// What the models of OpenCode cost. It knows the prices, but the library that
// starts it does not pass them on. So it is asked by itself, for a moment: no
// session is started and no model is called.
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { tmpdir } from "node:os";
import type { ModelPrice } from "@asmodeus/contracts";
import { type Asking, askingEnv } from "./tools.ts";

type Price = Omit<ModelPrice, "model">;

interface Listed {
  id: string;
  providerID: string;
  cost?: {
    input?: number;
    output?: number;
    cache?: { read?: number; write?: number };
  }[];
}

/** The normal price of a model. A price of 0 says that it is not known. */
function priceOf({ cost }: Listed): Price | undefined {
  // The first one holds for requests of a normal length.
  const { input, output, cache } = cost?.[0] ?? {};
  if (!input || !output) return undefined;
  return {
    input,
    output,
    ...(cache?.read ? { cacheRead: cache.read } : {}),
    ...(cache?.write ? { cacheWrite: cache.write } : {}),
  };
}

/** The list prices of these models, as far as the tool names them in time. */
export async function openCodePrices(
  path: string,
  models: string[],
  { env, limit }: Asking,
): Promise<Map<string, Price>> {
  const password = randomBytes(24).toString("base64url");
  const headers = {
    Authorization: `Basic ${Buffer.from(`opencode:${password}`).toString("base64")}`,
  };
  const signal = AbortSignal.timeout(limit);
  // It ends when its input is closed, so also when the runner ends.
  const child = spawn(
    path,
    ["serve", "--stdio", "--hostname", "127.0.0.1", "--port", "0"],
    {
      cwd: tmpdir(),
      env: {
        ...askingEnv(env),
        OPENCODE_SERVER_PASSWORD: password,
        OPENCODE_DISABLE_AUTOUPDATE: "1",
      },
      stdio: ["pipe", "pipe", "ignore"],
    },
  );
  child.stdin.on("error", () => {});
  const ended = new Promise<void>((done) => {
    child.once("error", () => done());
    child.once("exit", () => done());
  });
  let listed = new Map<string, Price | undefined>();
  try {
    const url = await new Promise<string>((found, failed) => {
      let said = "";
      child.stdout.on("data", (data) => {
        said += data;
        const at = /http:\/\/127\.0\.0\.1:\d+/.exec(said)?.[0];
        if (at) found(at);
      });
      const none = () => failed(new Error("It did not start."));
      ended.then(none);
      signal.addEventListener("abort", none);
    });
    // The list grows while it starts.
    while (!models.every((model) => listed.has(model))) {
      const response = await fetch(`${url}/api/model`, { headers, signal });
      const { data } = (await response.json()) as { data: Listed[] };
      listed = new Map(
        data.map((one) => [`${one.providerID}/${one.id}`, priceOf(one)]),
      );
      await new Promise((next) => setTimeout(next, 100));
    }
  } catch {
    // Without an answer the prices stay unknown, and that is said.
  } finally {
    child.stdin.end();
    const killing = setTimeout(() => child.kill("SIGKILL"), 2000);
    await ended;
    clearTimeout(killing);
  }
  return new Map(
    models.flatMap((model) => {
      const price = listed.get(model);
      return price ? [[model, price] as const] : [];
    }),
  );
}
