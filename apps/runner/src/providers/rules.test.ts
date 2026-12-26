import { readdir, readFile } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { requireVersion } from "./daemon.ts";
import { defaultSizes, type ListedModel, pickModel } from "./models.ts";
import { effortFor, toStep, wholeRows } from "./service.ts";
import { rewriteArgs, toolEnv } from "./settings.ts";
import { abilities, toolInfo } from "./tools.ts";
import { createMeter } from "./usage.ts";

it("lets only this folder import the library", async () => {
  const root = fileURLToPath(new URL("../../../../", import.meta.url));
  const own = join("apps", "runner", "src", "providers") + sep;
  const uses = /(from|import|require)\s*\(?\s*["']@getpaseo\//;
  const wrong: string[] = [];
  const read = async (dir: string) => {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      if (["node_modules", "dist", "target"].includes(entry.name)) continue;
      const path = join(dir, entry.name);
      if (entry.isDirectory()) await read(path);
      else if (/\.[cm]?[jt]sx?$/.test(entry.name)) {
        const name = relative(root, path);
        if (!name.startsWith(own) && uses.test(await readFile(path, "utf8")))
          wrong.push(name);
      }
    }
  };
  await read(join(root, "apps"));
  await read(join(root, "packages"));
  expect(wrong).toEqual([]);
});

it("refuses another version of the library", () => {
  expect(() => requireVersion("@getpaseo/server", "0.22.4")).not.toThrow();
  expect(() => requireVersion("@getpaseo/server", "0.22.5")).toThrow(/0.22.4/);
});

it("asks only for an effort that the model has", () => {
  const flash = ["default", "low", "high", "max"];
  expect(effortFor("high", flash)).toBe("high");
  expect(effortFor("medium", flash)).toBeUndefined();
  expect(effortFor("medium", [])).toBeUndefined();
  expect(effortFor("medium")).toBeUndefined();
});

it("takes names and abilities from where they are written", () => {
  expect(toolInfo("claude")).toEqual({
    key: "claude",
    name: "Claude Code",
    by: "Anthropic",
    command: "claude",
  });
  expect(abilities.opencode.asksBeforeActing).toBe(false);
  expect(abilities.opencode.ownServerPerRun).toBe(true);
  expect(abilities.codex.reportsDollars).toBe(false);
  expect(
    Object.values(abilities).some((tool) => tool.showsAnsweringModel),
  ).toBe(false);
});

describe("the arguments of a tool", () => {
  it("replaces what the library lets Claude Code load", () => {
    const args = rewriteArgs("claude", [
      "--output-format",
      "stream-json",
      "--setting-sources=user,project,local",
      "--settings",
      "{}",
      "--mcp-config",
      "x.json",
      "--tools",
      "default",
      "extra",
      "--model=haiku",
    ]);
    expect(args).toEqual([
      "--output-format",
      "stream-json",
      "--model=haiku",
      "--tools=Bash,Read,Edit,Write,Glob,Grep",
      "--setting-sources=",
      "--strict-mcp-config",
      "--disable-slash-commands",
      "--settings",
      '{"disableAllHooks":true}',
    ]);
    expect(args.filter((arg) => arg.startsWith("--setting-sources"))).toEqual([
      "--setting-sources=",
    ]);
  });

  it("does not give tools to a call that had none", () => {
    const args = rewriteArgs("claude", ["--tools=", "--setting-sources=user"]);
    expect(args.filter((arg) => arg.startsWith("--tools"))).toEqual([
      "--tools=",
    ]);
    expect(args).not.toContain("--setting-sources=user");
  });

  it("turns off what Codex would add", () => {
    const args = rewriteArgs("codex", ["app-server", "--enable", "goals"]);
    expect(args).not.toContain("--enable");
    expect(args).toContain("multi_agent");
    for (const feature of [
      "shell_snapshot",
      "browser_use",
      "browser_use_external",
      "computer_use",
      "image_generation",
      "in_app_browser",
    ])
      expect(args[args.indexOf(feature) - 1]).toBe("--disable");
    expect(args.join(" ")).not.toContain("code_mode_host");
    expect(args).toContain("project_doc_max_bytes=0");
    expect(rewriteArgs("codex", ["--version"])).toEqual(["--version"]);
  });
});

it("passes on only listed parts of the environment", () => {
  const env = toolEnv(
    "opencode",
    {
      PATH: "/usr/bin",
      HOME: "/person",
      SSH_AUTH_SOCK: "/agent",
      ANTHROPIC_API_KEY: "a",
      CLAUDE_CODE_OAUTH_TOKEN: "b",
      AWS_SECRET_ACCESS_KEY: "c",
      PASEO_HOME: "/service",
      PASEO_AGENT_ID: "1",
      USER: "someone",
      LOGNAME: "someone",
      CLAUDE_CONFIG_DIR: "/elsewhere",
    },
    "/run/home",
  );
  expect(env).toMatchObject({
    PATH: "/usr/bin",
    HOME: "/run/home",
    PASEO_AGENT_ID: "1",
    OPENCODE_DISABLE_PROJECT_CONFIG: "1",
    USER: "someone",
    LOGNAME: "someone",
  });
  for (const name of [
    "SSH_AUTH_SOCK",
    "ANTHROPIC_API_KEY",
    "CLAUDE_CODE_OAUTH_TOKEN",
    "AWS_SECRET_ACCESS_KEY",
    "PASEO_HOME",
    "CLAUDE_CONFIG_DIR",
  ])
    expect(env).not.toHaveProperty(name);
});

describe("the numbers of a run", () => {
  const asked = { model: "m", size: "strong", coveredByPlan: true } as const;

  it("takes the cache out of Codex's input and adds each request once", () => {
    const meter = createMeter({ ...asked, tool: "codex" });
    expect(meter.result()).toBeUndefined();
    const one = {
      inputTokens: 120,
      cachedInputTokens: 20,
      outputTokens: 7,
      totalCostUsd: 0,
    };
    meter.update(one);
    meter.update(one);
    meter.update({ ...one, inputTokens: 220 });
    meter.turnEnd({ ...one, inputTokens: 220 });
    expect(meter.result()).toEqual({
      provider: "codex",
      model: "m",
      size: "strong",
      input: 300,
      cacheRead: 40,
      output: 14,
      howKnown: "not_known",
      coveredByPlan: true,
    });
  });

  it("adds Claude's turns and takes its dollars as a sum", () => {
    const meter = createMeter({ ...asked, tool: "claude" });
    const turn = { inputTokens: 100, outputTokens: 7 };
    meter.turnEnd({ ...turn, totalCostUsd: 0.1 });
    meter.turnEnd({ ...turn, totalCostUsd: 0.3 });
    expect(meter.result()).toMatchObject({
      input: 200,
      output: 14,
      usd: 0.3,
      howKnown: "reported",
    });
    expect(meter.result()).not.toHaveProperty("cacheRead");
  });

  it("takes OpenCode's numbers as a sum and 0 dollars as not known", () => {
    const meter = createMeter({ ...asked, tool: "opencode" });
    meter.update({ inputTokens: 100, outputTokens: 7, totalCostUsd: 0 });
    meter.turnEnd({ inputTokens: 300, outputTokens: 21, totalCostUsd: 0 });
    expect(meter.result()).toMatchObject({
      input: 300,
      output: 21,
      howKnown: "not_known",
    });
    expect(meter.result()).not.toHaveProperty("usd");
  });
});

it("turns a changed file into a step of its own", () => {
  const item = { type: "tool_call", callId: "c", status: "completed" };
  expect(
    toStep({ ...item, detail: { type: "edit", filePath: "a.txt" } }),
  ).toEqual({ type: "file", id: "c", path: "a.txt", status: "done" });
  expect(
    toStep({ ...item, detail: { type: "read", filePath: "a.txt" } }),
  ).toBeUndefined();
});

describe("the sizes", () => {
  const model = (key: string, isDefault = false): ListedModel => ({
    key,
    name: key,
    about: "",
    isDefault,
    efforts: [],
  });

  it("gives one connected tool its own three models", () => {
    const claude = ["x-opus-6[1m]", "x-opus-6", "x-sonnet-6", "x-haiku-5"];
    expect(
      defaultSizes(
        "claude",
        claude.map((key) => model(key)),
      ),
    ).toEqual({
      small: { tool: "claude", model: "x-haiku-5" },
      standard: { tool: "claude", model: "x-sonnet-6" },
      strong: { tool: "claude", model: "x-opus-6" },
    });
    expect(defaultSizes("codex", [model("a"), model("b", true)]).small).toEqual(
      { tool: "codex", model: "b" },
    );
  });

  it("leaves OpenCode's free models when there is an account", () => {
    const listed = [model("opencode/free"), model("other/own")];
    expect(defaultSizes("opencode", listed).small?.model).toBe("other/own");
  });

  const chosen = {
    standard: { tool: "opencode", model: "gone" },
    strong: { tool: "claude", model: "opus" },
  } as const;
  const listed = { claude: ["opus"], opencode: ["other"] };

  it("uses the next size up and says so", () => {
    expect(pickModel("small", chosen, listed)).toEqual({
      tool: "claude",
      model: "opus",
      size: "strong",
      asked: "small",
      gone: [{ tool: "opencode", model: "gone", size: "standard" }],
    });
  });

  it("never goes down", () => {
    expect(
      pickModel("strong", { small: { tool: "claude", model: "opus" } }, listed),
    ).toBeUndefined();
  });
});

it("gives text on only when it is whole", () => {
  const text = { item: { type: "assistant_message" } };
  const command = { item: { type: "tool_call" } };
  expect(wholeRows([command, text], false)).toEqual([command]);
  expect(wholeRows([command, text], true)).toEqual([command, text]);
  expect(wholeRows([text, command], false)).toEqual([text, command]);
  expect(wholeRows([], false)).toEqual([]);
});
