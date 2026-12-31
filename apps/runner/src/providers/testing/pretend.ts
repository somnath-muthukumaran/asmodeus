// A small pretend tool. It speaks the part of Claude Code's protocol that is
// needed: it asks the model, runs the command it is told to and can be stopped.
import { type ChildProcess, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createInterface } from "node:readline";

const args = process.argv.slice(2);
if (args[0] === "--version") {
  process.stdout.write("9.9.9 (pretend)\n");
  process.exit(0);
}
if (args[0] === "auth") {
  process.stdout.write('{"loggedIn": true}\n');
  process.exit(0);
}

const flag = args.find((arg) => arg.startsWith("--model="));
let model = flag?.split("=")[1] ?? "pretend-model";
const session = randomUUID();
const chat: unknown[] = [];
let running: ChildProcess | undefined;
let stopped = false;

const out = (message: Record<string, unknown>) =>
  process.stdout.write(
    `${JSON.stringify({ session_id: session, uuid: randomUUID(), parent_tool_use_id: null, ...message })}\n`,
  );

async function askModel() {
  const response = await fetch(
    `${process.env.ANTHROPIC_BASE_URL}/v1/messages`,
    {
      method: "POST",
      body: JSON.stringify({
        model,
        stream: true,
        messages: chat,
        tools: [{ name: "Bash" }],
      }),
    },
  );
  // biome-ignore lint/suspicious/noExplicitAny: a block of the protocol
  let block: any;
  let json = "";
  let text = "";
  for (const line of (await response.text()).split("\n")) {
    if (!line.startsWith("data: ")) continue;
    const event = JSON.parse(line.slice(6));
    if (event.type === "content_block_start") block = event.content_block;
    if (event.type === "content_block_delta") {
      json += event.delta.partial_json ?? "";
      text += event.delta.text ?? "";
    }
  }
  return block.type === "tool_use"
    ? { ...block, input: JSON.parse(json) }
    : { type: "text", text };
}

const usage = {
  input_tokens: 100,
  cache_creation_input_tokens: 30,
  cache_read_input_tokens: 20,
  output_tokens: 7,
};
let cost = 0;

// As the real one: unless it was told not to, it asks before it runs a command.
const asks = args.includes("--permission-mode=default");
const waiting = new Map<string, (answer: unknown) => void>();

async function permitted(input: unknown, id: string) {
  if (!asks) return undefined;
  const request_id = randomUUID();
  const answer = new Promise<unknown>((done) => waiting.set(request_id, done));
  out({
    type: "control_request",
    request_id,
    request: {
      subtype: "can_use_tool",
      tool_name: "Bash",
      input,
      tool_use_id: id,
    },
  });
  const { behavior, message } = (await answer) as {
    behavior: string;
    message?: string;
  };
  return behavior === "allow" ? undefined : (message ?? "Refused.");
}

async function turn(content: unknown) {
  stopped = false;
  chat.push({ role: "user", content });
  out({
    type: "system",
    subtype: "init",
    model,
    cwd: process.cwd(),
    tools: ["Bash"],
    mcp_servers: [],
    permissionMode: "bypassPermissions",
    slash_commands: [],
    apiKeySource: "none",
    output_style: "default",
  });
  let requests = 0;
  while (!stopped) {
    const block = await askModel();
    requests++;
    cost += 0.001;
    out({
      type: "assistant",
      message: {
        id: `msg_${randomUUID()}`,
        type: "message",
        role: "assistant",
        model,
        content: [block],
        usage,
      },
    });
    chat.push({ role: "assistant", content: [block] });
    if (block.type !== "tool_use") break;
    const refused = await permitted(block.input, block.id);
    const output = await new Promise<string>((done) => {
      if (refused !== undefined) return done(refused);
      let text = "";
      running = spawn("sh", ["-c", block.input.command], { detached: true });
      running.stdout?.on("data", (chunk) => {
        text += chunk;
      });
      running.on("close", () => done(text));
    });
    running = undefined;
    if (stopped) break;
    const result = [
      { type: "tool_result", tool_use_id: block.id, content: output },
    ];
    chat.push({ role: "user", content: result });
    out({ type: "user", message: { role: "user", content: result } });
  }
  const total = Object.fromEntries(
    Object.entries(usage).map(([name, value]) => [name, value * requests]),
  );
  out({
    type: "result",
    subtype: stopped ? "error_during_execution" : "success",
    is_error: stopped,
    result: stopped ? "" : "ok",
    num_turns: requests,
    duration_ms: 1,
    duration_api_ms: 1,
    stop_reason: null,
    total_cost_usd: cost,
    usage: total,
    modelUsage: {},
    permission_denials: [],
    errors: [],
  });
}

let current = Promise.resolve();

createInterface({ input: process.stdin }).on("line", async (line) => {
  const message = JSON.parse(line);
  if (message.type === "control_response") {
    const { request_id, response } = message.response;
    waiting.get(request_id)?.(response);
    return;
  }
  if (message.type === "control_request") {
    if (message.request.subtype === "set_model") model = message.request.model;
    if (message.request.subtype === "interrupt") {
      stopped = true;
      try {
        if (running?.pid) process.kill(-running.pid, "SIGKILL");
      } catch {
        // The runner may have ended the command a moment before.
      }
      // As the real one: the stopped turn has ended before this is answered.
      await current;
    }
    out({
      type: "control_response",
      response: {
        subtype: "success",
        request_id: message.request_id,
        response: { commands: [], models: [], agents: [] },
      },
    });
  } else if (message.type === "user") {
    out({
      type: "user",
      message: message.message,
      uuid: message.uuid,
      isReplay: true,
    });
    current = turn(message.message.content);
  }
});
process.stdin.on("end", () => process.exit(0));
