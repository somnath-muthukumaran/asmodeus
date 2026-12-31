// A made-up model on a local port. It speaks the three protocols the tools use,
// keeps every request and tells the tool which shell command to run.
import { createServer, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

export interface MadeUpModel {
  url: string;
  /** The command the next turn runs. Empty: the model only answers "ok". */
  script: string;
  /** What it answers in words, in two parts. The second waits for `after`. */
  words: { first: string; after: Promise<void>; second: string };
  /** Every request body, as text. */
  requests: string[];
  close(): void;
}

// biome-ignore lint/suspicious/noExplicitAny: request bodies of three protocols
type Json = Record<string, any>;

const tokens = { cacheWrite: 30, cacheRead: 20, output: 7 };
// Each request has more input than the one before, as with a real chat.
const inputOf = (id: string) => 100 * Number(id);

function events(res: ServerResponse) {
  res.writeHead(200, { "content-type": "text/event-stream" });
  return (name: string, data: unknown) => {
    if (name) res.write(`event: ${name}\n`);
    res.write(
      `data: ${typeof data === "string" ? data : JSON.stringify(data)}\n\n`,
    );
  };
}

const named = (tools: Json[], names: string[]) =>
  names.find((name) =>
    tools.some((tool) => (tool.name ?? tool.function?.name) === name),
  );

type Words = MadeUpModel["words"];

// The Anthropic protocol.
async function messages(
  res: ServerResponse,
  body: Json,
  id: string,
  script: string,
  words: Words,
) {
  const last = body.messages?.at(-1);
  const answered = JSON.stringify(last?.content ?? "").includes(
    '"tool_result"',
  );
  const tool = named(body.tools ?? [], ["Bash"]);
  const call = tool && !answered && script;
  const send = events(res);
  const usage = {
    input_tokens: inputOf(id),
    cache_creation_input_tokens: tokens.cacheWrite,
    cache_read_input_tokens: tokens.cacheRead,
    output_tokens: 1,
  };
  send("message_start", {
    type: "message_start",
    message: {
      id: `msg_${id}`,
      type: "message",
      role: "assistant",
      model: "made-up-model",
      content: [],
      stop_reason: null,
      usage,
    },
  });
  send("content_block_start", {
    type: "content_block_start",
    index: 0,
    content_block: call
      ? { type: "tool_use", id: `toolu_${id}`, name: tool, input: {} }
      : { type: "text", text: "" },
  });
  send("content_block_delta", {
    type: "content_block_delta",
    index: 0,
    delta: call
      ? {
          type: "input_json_delta",
          partial_json: JSON.stringify({ command: script, description: "x" }),
        }
      : { type: "text_delta", text: words.first },
  });
  if (!call && words.second) {
    await words.after;
    send("content_block_delta", {
      type: "content_block_delta",
      index: 0,
      delta: { type: "text_delta", text: words.second },
    });
  }
  send("content_block_stop", { type: "content_block_stop", index: 0 });
  send("message_delta", {
    type: "message_delta",
    delta: { stop_reason: call ? "tool_use" : "end_turn" },
    usage: { output_tokens: tokens.output },
  });
  send("message_stop", { type: "message_stop" });
  res.end();
}

// The OpenAI Responses protocol.
async function responses(
  res: ServerResponse,
  body: Json,
  id: string,
  script: string,
  words: Words,
) {
  const answered = String(body.input?.at(-1)?.type).endsWith("call_output");
  const tool = named(body.tools ?? [], [
    "exec_command",
    "shell_command",
    "shell",
  ]);
  let item: Json = {
    type: "message",
    id: `m_${id}`,
    role: "assistant",
    status: "completed",
    content: [
      {
        type: "output_text",
        text: words.first + words.second,
        annotations: [],
      },
    ],
  };
  if (tool && !answered && script) {
    const args =
      tool === "exec_command"
        ? { cmd: script, yield_time_ms: 30000 }
        : tool === "shell"
          ? { command: ["bash", "-lc", script] }
          : { command: script };
    item = {
      type: "function_call",
      id: `fc_${id}`,
      call_id: `call_${id}`,
      name: tool,
      arguments: JSON.stringify(args),
      status: "completed",
    };
  }
  const send = events(res);
  send("response.created", {
    type: "response.created",
    response: { id: `resp_${id}` },
  });
  if (item.type === "message") {
    const part = { item_id: item.id, output_index: 0, content_index: 0 };
    send("response.output_item.added", {
      type: "response.output_item.added",
      output_index: 0,
      item: { ...item, status: "in_progress", content: [] },
    });
    for (const delta of [words.first, words.second].filter(Boolean)) {
      if (delta === words.second) await words.after;
      send("response.output_text.delta", {
        type: "response.output_text.delta",
        ...part,
        delta,
      });
    }
  }
  send("response.output_item.done", {
    type: "response.output_item.done",
    output_index: 0,
    item,
  });
  const input = inputOf(id) + tokens.cacheRead;
  send("response.completed", {
    type: "response.completed",
    response: {
      id: `resp_${id}`,
      output: [item],
      usage: {
        input_tokens: input,
        input_tokens_details: { cached_tokens: tokens.cacheRead },
        output_tokens: tokens.output,
        output_tokens_details: { reasoning_tokens: 0 },
        total_tokens: input + tokens.output,
      },
    },
  });
  res.end();
}

// The chat completions protocol.
async function chat(
  res: ServerResponse,
  body: Json,
  id: string,
  script: string,
  words: Words,
) {
  const answered = body.messages?.at(-1)?.role === "tool";
  const tool = named(body.tools ?? [], ["bash", "shell"]);
  const call = tool && !answered && script;
  const send = events(res);
  const base = {
    id: `c${id}`,
    object: "chat.completion.chunk",
    created: 1,
    model: "made-up-model",
  };
  const delta = call
    ? {
        role: "assistant",
        tool_calls: [
          {
            index: 0,
            id: `call_${id}`,
            type: "function",
            function: {
              name: tool,
              arguments: JSON.stringify({ command: script, description: "x" }),
            },
          },
        ],
      }
    : { role: "assistant", content: words.first };
  const prompt = inputOf(id) + tokens.cacheRead;
  send("", { ...base, choices: [{ index: 0, delta, finish_reason: null }] });
  if (!call && words.second) {
    await words.after;
    const more = { content: words.second };
    send("", {
      ...base,
      choices: [{ index: 0, delta: more, finish_reason: null }],
    });
  }
  send("", {
    ...base,
    choices: [
      { index: 0, delta: {}, finish_reason: call ? "tool_calls" : "stop" },
    ],
    usage: {
      prompt_tokens: prompt,
      completion_tokens: tokens.output,
      total_tokens: prompt + tokens.output,
      prompt_tokens_details: { cached_tokens: tokens.cacheRead },
    },
  });
  send("", "[DONE]");
  res.end();
}

export async function startModel(): Promise<MadeUpModel> {
  let count = 0;
  const server = createServer((req, res) => {
    let text = "";
    req.on("data", (chunk) => {
      text += chunk;
    });
    req.on("end", () => {
      const path = req.url?.split("?")[0] ?? "";
      const id = String(++count);
      let body: Json = {};
      try {
        body = JSON.parse(text);
      } catch {}
      if (text) model.requests.push(text);
      const json = (status: number, value: unknown) =>
        res
          .writeHead(status, { "content-type": "application/json" })
          .end(JSON.stringify(value));
      if (path.endsWith("/count_tokens")) json(200, { input_tokens: 10 });
      else if (path.endsWith("/messages") && !body.stream)
        // Claude Code asks this way whether it may use a model.
        json(200, {
          id: `msg_${id}`,
          type: "message",
          role: "assistant",
          model: body.model,
          content: [{ type: "text", text: "ok" }],
          stop_reason: "end_turn",
          usage: { input_tokens: 1, output_tokens: 1 },
        });
      else if (path.endsWith("/messages"))
        messages(res, body, id, model.script, model.words);
      else if (path.endsWith("/responses"))
        responses(res, body, id, model.script, model.words);
      else if (path.endsWith("/chat/completions"))
        chat(res, body, id, model.script, model.words);
      else if (path.endsWith("/models")) json(200, { data: [], models: [] });
      else json(404, {});
    });
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const model: MadeUpModel = {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    script: "",
    words: { first: "ok", after: Promise.resolve(), second: "" },
    requests: [],
    close() {
      server.close();
      server.closeAllConnections();
    },
  };
  return model;
}
