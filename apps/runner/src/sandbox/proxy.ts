// The only way out of a space. It lets named hosts through and nothing else, and
// does not look into what passes.
import { timingSafeEqual } from "node:crypto";
import { lookup } from "node:dns/promises";
import { createServer, type IncomingMessage } from "node:http";
import {
  type AddressInfo,
  BlockList,
  connect,
  isIP,
  type Socket,
} from "node:net";
import type { ToolKey } from "../providers/types.ts";

/** A name that no computer has. */
export const wishHost = "wishes.asmodeus.invalid";

import type { Internet } from "./types.ts";

/** What each tool needs to reach its own service. */
export const toolHosts: Record<ToolKey, string[]> = {
  claude: ["api.anthropic.com", "platform.claude.com"],
  codex: ["chatgpt.com", "auth.openai.com", "api.openai.com"],
  opencode: ["opencode.ai", "models.opencode.ai", "models.dev"],
};

export const registryHosts = [
  "registry.npmjs.org",
  "registry.yarnpkg.com",
  "pypi.org",
  "files.pythonhosted.org",
  "proxy.golang.org",
  "sum.golang.org",
  "repo.maven.apache.org",
  "repo1.maven.org",
  "plugins.gradle.org",
  "services.gradle.org",
  "index.crates.io",
  "static.crates.io",
  "rubygems.org",
];

export function hostsFor(internet: Internet): string[] | "any" {
  if (internet === "any") return "any";
  return internet === "registry" ? registryHosts : [];
}

// This computer and the network it is in are never a website.
const inside = new BlockList();
for (const [net, bits] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["224.0.0.0", 3],
] as const)
  inside.addSubnet(net, bits, "ipv4");
for (const [net, bits] of [
  ["::", 128],
  ["::1", 128],
  ["64:ff9b::", 96],
  ["fc00::", 7],
  ["fe80::", 10],
  ["ff00::", 8],
] as const)
  inside.addSubnet(net, bits, "ipv6");

export function isInside(address: string): boolean {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address)?.[1];
  if (mapped) return inside.check(mapped, "ipv4");
  const family = isIP(address);
  // An IPv4 address written as IPv6 in another way is refused as well.
  if (family === 0 || /^::ffff:/i.test(address)) return true;
  return inside.check(address, family === 4 ? "ipv4" : "ipv6");
}

export interface Proxy {
  /** For TCP only. */
  port: number;
  refused(): string[];
  close(): void;
}

export async function startProxy(options: {
  hosts: string[] | "any";
  /** Whoever does not know it is refused. */
  password?: string;
  socket?: string;
  find?: (host: string) => Promise<string>;
  /** Hears what the guard inside a space sends. It goes nowhere else. */
  asked?: (body: string) => void;
}): Promise<Proxy> {
  const { hosts, password } = options;
  const find = options.find ?? (async (host) => (await lookup(host)).address);
  const refused = new Set<string>();
  const wanted = Buffer.from(
    `Basic ${Buffer.from(`run:${password}`).toString("base64")}`,
  );
  const known = (request: IncomingMessage) => {
    if (password === undefined) return true;
    const given = Buffer.from(request.headers["proxy-authorization"] ?? "");
    return given.length === wanted.length && timingSafeEqual(given, wanted);
  };
  const sockets = new Set<Socket>();
  const keep = (socket: Socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
    socket.on("error", () => socket.destroy());
  };

  const server = createServer((request, response) => {
    if (options.asked && request.url === `http://${wishHost}/`) {
      let body = "";
      request.on("data", (chunk) => {
        if (body.length < 4000) body += chunk;
      });
      request.on("end", () => {
        options.asked?.(body);
        response.writeHead(200).end();
      });
      return;
    }
    response
      .writeHead(403)
      .end("Only encrypted connections to allowed addresses.\n");
  });
  server.on("connection", keep);
  server.on("connect", async (request, client: Socket, head: Buffer) => {
    const no = (line: string) => client.end(`HTTP/1.1 ${line}\r\n\r\n`);
    if (!known(request))
      return no(
        '407 Proxy Authentication Required\r\nProxy-Authenticate: Basic realm="run"',
      );
    const match = /^([a-z0-9.-]+):(\d+)$/i.exec(request.url ?? "");
    const host = match?.[1]?.toLowerCase().replace(/\.$/, "") ?? "";
    const refuse = () => {
      if (refused.size < 100) refused.add(host || "an address by number");
      no("403 Forbidden");
    };
    if (match?.[2] !== "443" || isIP(host)) return refuse();
    if (hosts !== "any" && !hosts.includes(host)) return refuse();
    let address: string;
    try {
      address = await find(host);
    } catch {
      return no("502 Bad Gateway");
    }
    // Checked after the name was looked up, so a name cannot point inside.
    if (isInside(address)) return refuse();
    if (client.destroyed) return;
    const upstream = connect({ host: address, port: 443 }, () => {
      client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
      upstream.write(head);
      upstream.pipe(client);
      client.pipe(upstream);
    });
    keep(upstream);
    upstream.on("close", () => client.destroy());
    client.on("close", () => upstream.destroy());
  });
  await new Promise<void>((done, failed) => {
    server.on("error", failed);
    if (options.socket) server.listen(options.socket, done);
    else server.listen(0, "127.0.0.1", done);
  });
  return {
    port: options.socket ? 0 : (server.address() as AddressInfo).port,
    refused: () => [...refused],
    close() {
      server.close();
      for (const socket of sockets) socket.destroy();
    },
  };
}
