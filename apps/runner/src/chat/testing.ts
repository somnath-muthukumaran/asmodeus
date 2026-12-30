// A made-up server and made-up work for the tests.
import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import type { ToolHere } from "@asmodeus/contracts";
import type { MessageWork } from "./types.ts";

export const tool: ToolHere = {
  tool: "claude",
  ready: true,
  usedUp: false,
  models: { standard: "made-up" },
};

export const work = (more: Partial<MessageWork> = {}): MessageWork => ({
  messageId: "m1",
  token: "token-of-the-message",
  step: "reading",
  tool: "claude",
  model: "made-up",
  size: "standard",
  effort: "low",
  coveredByPlan: true,
  instructions: "INSTRUCTIONS for sorting",
  text: "Add a filter",
  files: [],
  earlier: [],
  repositories: [],
  ...more,
});

export interface Seen {
  path: string;
  headers: Record<string, string | string[] | undefined>;
  body: unknown;
}

/** `takes` is given out in order. After the last one nothing waits. */
export async function madeUpServer(takes: MessageWork[] = []) {
  const seen: Seen[] = [];
  const state = {
    takes: [...takes],
    /** What the next answers get instead of 200. */
    fail: [] as { path: "take" | "answer"; status: number; code?: string }[],
  };
  const server = createServer((request, response) => {
    let text = "";
    request.on("data", (chunk) => {
      text += chunk;
    });
    request.on("end", () => {
      const path = request.url ?? "";
      seen.push({
        path,
        headers: request.headers,
        body: JSON.parse(text || "null"),
      });
      if (path === "/messages/waiting") {
        const waiting =
          state.takes.length > 0 || state.fail.some((f) => f.path === "take");
        response.end(JSON.stringify({ waiting }));
        return;
      }
      if (path === "/runs") {
        response.end(JSON.stringify({ runs: [] }));
        return;
      }
      const kind = path === "/messages/take" ? "take" : "answer";
      const at = state.fail.findIndex((f) => f.path === kind);
      const [wrong] = at < 0 ? [] : state.fail.splice(at, 1);
      const next = !wrong && kind === "take" ? state.takes.shift() : undefined;
      if (wrong) {
        response.writeHead(wrong.status);
        response.end(
          JSON.stringify({ code: wrong.code, message: "Not possible." }),
        );
      } else if (kind === "take" && !next) {
        response.writeHead(204);
        response.end();
      } else {
        response.writeHead(200);
        response.end(JSON.stringify(next ?? {}));
      }
    });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const at = (path: string) => seen.filter((one) => one.path === path);
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    state,
    seen,
    takes: () => at("/messages/take"),
    answers: () => seen.filter((one) => one.path.endsWith("/answer")),
    close() {
      server.close();
      server.closeAllConnections();
    },
  };
}
