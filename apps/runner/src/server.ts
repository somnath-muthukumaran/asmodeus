import { createHash, timingSafeEqual } from "node:crypto";
import { createServer, type Server } from "node:http";

const hash = (text: string) => createHash("sha256").update(text).digest();

/** With a secret, only requests that carry it are answered. */
export function createRunnerServer(secret?: string): Server {
  const wanted = secret && hash(`Bearer ${secret}`);
  return createServer((request, response) => {
    const answer = (status: number, text: string) => {
      response.writeHead(status, {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "no-store",
      });
      response.end(text);
    };
    const given = hash(request.headers.authorization ?? "");
    if (wanted && !timingSafeEqual(given, wanted))
      return answer(401, "Not signed in");
    if (request.method === "GET" && request.url === "/")
      return answer(200, "Asmodeus runner is running.");
    answer(404, "Not found");
  });
}
