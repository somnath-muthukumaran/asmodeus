import { connect } from "node:net";
import { describe, expect, test } from "vitest";
import { noteFromOutside } from "./outside.ts";
import { givePorts } from "./ports.ts";
import { protects } from "./protected.ts";
import { hostsFor, isInside, startProxy } from "./proxy.ts";
import { allowBubblewrap, spaceReady } from "./ready.ts";
import { cover, coverAll, covered, holdsSecret } from "./secrets.ts";
import { signInPlace } from "./signin.ts";

describe("the way out", () => {
  const ask = (port: number, target: string, password?: string) =>
    new Promise<string>((done) => {
      const socket = connect(port, "127.0.0.1", () => {
        const line = password
          ? `Proxy-Authorization: Basic ${Buffer.from(`run:${password}`).toString("base64")}\r\n`
          : "";
        socket.write(`CONNECT ${target} HTTP/1.1\r\n${line}\r\n`);
      });
      socket.once("data", (data) => {
        done(String(data).split(" ")[1] ?? "");
        socket.destroy();
      });
      socket.on("error", () => done("error"));
    });

  test("lets only listed names through, and no names that point inside", async () => {
    const asked: string[] = [];
    const proxy = await startProxy({
      hosts: ["allowed.test", "inside.test"],
      find: async (host) => {
        asked.push(host);
        return host === "inside.test" ? "192.168.1.5" : "127.0.0.1";
      },
    });
    for (const target of [
      "other.test:443",
      "allowed.test:22",
      "allowed.test.other.test:443",
      "1.1.1.1:443",
      "[::1]:443",
      "inside.test:443",
      "ALLOWED.test:443",
    ])
      expect(await ask(proxy.port, target), target).toBe("403");
    expect(asked).toEqual(["inside.test", "allowed.test"]);
    expect(proxy.refused()).toContain("other.test");
    proxy.close();
  });

  test("the one of the tool asks for a password", async () => {
    const proxy = await startProxy({ hosts: [], password: "right" });
    expect(await ask(proxy.port, "a.test:443")).toBe("407");
    expect(await ask(proxy.port, "a.test:443", "wrong")).toBe("407");
    expect(await ask(proxy.port, "a.test:443", "right")).toBe("403");
    proxy.close();
  });

  test("any website never means this computer or its network", () => {
    expect(hostsFor("any")).toBe("any");
    expect(hostsFor("none")).toEqual([]);
    expect(hostsFor("registry")).toContain("registry.npmjs.org");
    for (const address of [
      "127.0.0.1",
      "10.1.2.3",
      "172.20.0.1",
      "192.168.0.1",
      "169.254.169.254",
      "100.64.0.1",
      "0.0.0.0",
      "::1",
      "::",
      "fe80::1",
      "fd00::1",
      "::ffff:127.0.0.1",
      "::ffff:7f00:1",
      "nothing",
    ])
      expect(isInside(address), address).toBe(true);
    expect(isInside("93.184.216.34")).toBe(false);
    expect(isInside("2606:4700::1111")).toBe(false);
  });
});

describe("protected files", () => {
  const is = protects([".env*", "*.pem", "secrets/**", "config/live.json"]);
  test.each([
    ".env",
    "deep/down/.env.local",
    ".ENV",
    "a.pem",
    "x/a.pem",
    "secrets",
    "secrets/a/b",
    "x/secrets/a",
    "config/live.json",
  ])("%s is one", (path) => expect(is(path)).toBe(true));
  test.each([
    "env",
    "src/environment.ts",
    "pem.txt",
    "my-secrets.md",
    "config/other.json",
    "x/config/live.json",
  ])("%s is none", (path) => expect(is(path)).toBe(false));
});

describe("keys and passwords", () => {
  // Put together here, so that no text in the repository looks like a key.
  const made = (start: string) => start + "aB3".repeat(12);
  const jwt = ["eyJhbGciOiJ9", "eyJzdWIiOiJ9", "abcDEF123"].join(".");
  test.each([
    made("sk-ant-api03-"),
    made("sk-proj-"),
    made("ghp_"),
    made("github_pat_"),
    made("npm_"),
    made("sk_live_"),
    `AKIA${"ABCD".repeat(4)}`,
    jwt,
    `-----BEGIN PRIVATE KEY-----\n${made("")}\n-----END PRIVATE KEY-----`,
    `password = "correct horse"`,
    "DB_PASSWORD=hunter2hunter2",
    `{"apiKey": "${made("x")}"}`,
    `Authorization: Bearer ${made("")}`,
    "postgres://app:s3cretpass@db/app",
  ])("%#: is covered", (text) => {
    const result = cover(`before ${text} after`);
    expect(result).toContain(covered);
    expect(result).toMatch(/^before /);
    expect(result).toMatch(/after$/);
    for (const value of [
      "aB3aB3",
      "correct horse",
      "hunter2",
      "s3cret",
      "ABCDABCD",
      "eyJzdWIiOi",
    ])
      expect(result).not.toContain(value);
    expect(cover(result)).toBe(result);
  });
  test.each([
    "The token is missing.",
    "Ask for the password again",
    "const token = next();",
    "commit 0d64949fc2a1d5b7e8a90b1c2d3e4f5061728394",
    "tokens: 1200",
  ])("%s stays", (text) => expect(holdsSecret(text)).toBe(false));
  test("inside a whole value", () => {
    const value = { a: [made("ghp_"), 1, null], b: { c: "fine" } };
    expect(coverAll(value)).toEqual({
      a: [covered, 1, null],
      b: { c: "fine" },
    });
  });
});

describe("the check of the computer", () => {
  const failing = (at: number) => {
    let n = 0;
    return async () => {
      if (n++ === at) throw new Error("no");
    };
  };
  test("says what is missing, with the command and why", async () => {
    expect(await spaceReady("linux", failing(9))).toEqual({ ready: true });
    expect(await spaceReady("linux", failing(0))).toMatchObject({
      ready: false,
      command: "sudo apt install bubblewrap",
    });
    for (const at of [1, 2])
      expect(await spaceReady("linux", failing(at))).toMatchObject({
        ready: false,
        command: allowBubblewrap,
        why: expect.stringContaining("administrator"),
      });
    expect(await spaceReady("darwin", failing(0))).toMatchObject({
      ready: false,
    });
    expect(await spaceReady("win32")).toMatchObject({ ready: false });
  });
  test("never runs a command with more rights", async () => {
    const seen: string[] = [];
    await spaceReady("linux", async (command) => seen.push(command));
    expect(new Set(seen)).toEqual(new Set(["/usr/bin/bwrap"]));
  });
});

test("each tool gets the place of its own sign-in only", () => {
  const places = (["claude", "codex", "opencode"] as const).map((tool) =>
    signInPlace(tool, "/home/ann", "linux", () => true),
  );
  const files = places.map((p) => p.files.map((f) => f.inHome).join(" "));
  expect(files[0]).toBe(".claude/.credentials.json");
  expect(files[1]).toBe(".codex/auth.json");
  expect(files[2]).toBe(".local/share/opencode/opencode.db");
  expect(places.some((p) => p.keychain)).toBe(false);
  expect(signInPlace("claude", "/Users/ann", "darwin").keychain).toBe(true);
  expect(signInPlace("codex", "/Users/ann", "darwin").keychain).toBe(false);
});

test("ports are given out once and come back", async () => {
  const [one, two] = await Promise.all([givePorts(), givePorts()]);
  expect(new Set([...one.ports, ...two.ports]).size).toBe(10);
  one.giveBack();
  const three = await givePorts();
  expect(three.ports).toEqual(one.ports);
  two.giveBack();
  three.giveBack();
});

test("a note from outside has a label and hides nothing", () => {
  const key = `ghp_${"aB3".repeat(12)}`;
  const note = noteFromOutside(
    "https://a.test\n",
    `Hello\u200b \u202eyou\n${key}`,
  );
  expect(note).toEqual({
    label: "From outside, not checked",
    source: "https://a.test ",
    text: `Hello you\n${covered}`,
  });
});
