import { createServer, type Server } from "node:http";

export function createRunnerServer(): Server {
  return createServer((request, response) => {
    const found = request.method === "GET" && request.url === "/";
    response.writeHead(found ? 200 : 404, {
      "Content-Type": "text/plain; charset=utf-8",
    });
    response.end(found ? "Asmodeus runner is running." : "Not found");
  });
}
