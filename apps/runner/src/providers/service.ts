// The only place that talks to the library's service. Everything that leaves
// here is in our own shapes.
import { randomUUID } from "node:crypto";
import { DaemonClient } from "@getpaseo/client/internal/daemon-client";
import { cover, coverAll } from "../sandbox/secrets.ts";
import type {
  Effort,
  Model,
  Outcome,
  Permit,
  StepBody,
  ToolKey,
} from "./types.ts";
import type { Counts } from "./usage.ts";

export type ServiceEvent =
  | { type: "moved" }
  | { type: "usage"; counts: Counts }
  | { type: "question"; text: string }
  | { type: "turnStart"; turn: string | undefined }
  | {
      type: "turnEnd";
      turn: string | undefined;
      outcome: Outcome;
      reason?: string;
      counts?: Counts;
    };

export interface ListedModel extends Model {
  isDefault: boolean;
  efforts: string[];
}

export interface Service {
  models(folder: string): Promise<ListedModel[]>;
  open(chat: { folder: string; model: string; effort?: Effort }): Promise<void>;
  send(text: string): Promise<void>;
  change(model: string): Promise<void>;
  cancel(): Promise<void>;
  /** The steps the service has recorded since the last call. */
  news(turnEnded: boolean): Promise<StepBody[]>;
  /** The text that a tool is in the middle of. Keys in it are not covered. */
  unfinished(): string;
  reconnect(): Promise<void>;
  close(): Promise<void>;
}

// How each tool is told to act without asking: the closed space holds it.
const modes: Record<ToolKey, string> = {
  claude: "bypassPermissions",
  codex: "full-access",
  opencode: "build",
};

/**
 * The effort to ask for. Each model has its own ones, and a tool refuses any
 * other. Without a match the model works with its usual one.
 */
export const effortFor = (wanted: Effort, offered: string[] = []) =>
  offered.includes(wanted) ? wanted : undefined;

const progress = {
  running: "running",
  completed: "done",
  failed: "failed",
  canceled: "stopped",
} as const;

// biome-ignore lint/suspicious/noExplicitAny: a row of the library's record
export function toStep(item: any): StepBody | undefined {
  if (item.type === "assistant_message")
    return { type: "text", text: item.text };
  if (item.type === "reasoning") return { type: "thinking", text: item.text };
  if (item.type === "error") return { type: "error", message: item.message };
  if (item.type !== "tool_call") return undefined;
  const { detail, callId: id } = item;
  const status = progress[item.status as keyof typeof progress];
  if (detail.type === "shell") {
    // A command is named a moment after it was announced.
    if (!detail.command) return undefined;
    return {
      type: "command",
      id,
      command: detail.command,
      status,
      // What is still being written could end in half a key.
      ...(detail.output && status !== "running"
        ? { output: detail.output }
        : {}),
      ...(typeof detail.exitCode === "number"
        ? { exitCode: detail.exitCode }
        : {}),
    };
  }
  if (
    (detail.type === "edit" || detail.type === "write") &&
    detail.filePath !== ""
  )
    return { type: "file", id, path: detail.filePath, status };
  return undefined;
}

/**
 * The library lets a row of text grow while the tool writes. Text is given on
 * only when it is whole: half a key could not be told from other text.
 */
export function wholeRows<R extends { item: { type: string } }>(
  rows: R[],
  turnEnded: boolean,
): R[] {
  const type = rows.at(-1)?.item.type;
  const grows = type === "assistant_message" || type === "reasoning";
  return grows && !turnEnded ? rows.slice(0, -1) : rows;
}

export async function connectService(
  daemon: { url: string; password: string },
  tool: ToolKey,
  emit: (event: ServiceEvent) => void,
  permit?: Permit,
): Promise<Service> {
  // Only Claude Code was built to be asked this way.
  const asks = tool === "claude" ? permit : undefined;
  let agentId: string | undefined;
  let after: { epoch: string; seq: number } | undefined;
  let client: DaemonClient;
  let unfinished = "";

  const connect = async () => {
    client = new DaemonClient({
      url: daemon.url,
      password: daemon.password,
      clientId: randomUUID(),
      clientType: "cli",
    });
    client.on("agent_stream", ({ payload }) => {
      if (payload.agentId !== agentId) return;
      const { event } = payload;
      if (event.type === "timeline") emit({ type: "moved" });
      else if (event.type === "permission_requested" && asks) {
        const { request } = event;
        asks({ name: request.name, input: request.input ?? {} })
          // What cannot be judged is not let through.
          .catch(() => ({ allow: false as const, message: "Not allowed." }))
          .then((answer) =>
            client.respondToPermission(
              agentId as string,
              request.id,
              answer.allow
                ? { behavior: "allow" }
                : { behavior: "deny", message: answer.message },
            ),
          )
          // The turn may have ended meanwhile.
          .catch(() => {});
      } else if (event.type === "permission_requested")
        emit({
          type: "question",
          text: cover(event.request.title ?? event.request.name),
        });
      else if (event.type === "turn_started")
        emit({ type: "turnStart", turn: event.turnId });
      else if (event.type === "turn_completed")
        emit({
          type: "turnEnd",
          turn: event.turnId,
          outcome: "done",
          ...(event.usage ? { counts: event.usage } : {}),
        });
      else if (event.type === "turn_canceled")
        emit({ type: "turnEnd", turn: event.turnId, outcome: "stopped" });
      else if (event.type === "turn_failed")
        emit({
          type: "turnEnd",
          turn: event.turnId,
          outcome: "failed",
          reason: cover(event.error),
        });
    });
    client.on("agent_update", ({ payload }) => {
      if (payload.kind !== "upsert" || payload.agent.id !== agentId) return;
      const counts = payload.agent.lastUsage;
      if (counts) emit({ type: "usage", counts });
    });
    await client.connect();
    await client.fetchAgents({ subscribe: {} });
    if (agentId) client.subscribeAgentTimeline(agentId, () => {});
  };
  await connect();

  const models = async (folder: string): Promise<ListedModel[]> => {
    const listed = await client.listProviderModels(tool, { cwd: folder });
    if (listed.error) throw new Error(listed.error);
    return (listed.models ?? []).map((model) => ({
      key: model.id,
      name: model.label,
      about: model.description ?? "",
      isDefault: model.isDefault === true,
      efforts: (model.thinkingOptions ?? []).map((option) => option.id),
    }));
  };

  return {
    models,
    async open(chat) {
      const effort =
        chat.effort &&
        effortFor(
          chat.effort,
          await models(chat.folder)
            .then((all) => all.find((one) => one.key === chat.model)?.efforts)
            .catch(() => undefined),
        );
      const agent = await client.createAgent({
        config: {
          provider: tool,
          cwd: chat.folder,
          model: chat.model,
          modeId: asks ? "default" : modes[tool],
          ...(effort ? { thinkingOptionId: effort } : {}),
        },
      });
      agentId = agent.id;
      await client.subscribeAgentTimeline(agent.id, () => {}).ready;
    },
    async send(text) {
      await client.sendAgentMessage(agentId as string, cover(text));
    },
    async change(model) {
      await client.setAgentModel(agentId as string, model);
    },
    async cancel() {
      await client.cancelAgent(agentId as string);
    },
    async news(turnEnded) {
      if (!agentId) return [];
      const page = await client.fetchAgentTimeline(agentId, {
        // Every single row with its own number, so that none comes twice.
        projection: "canonical",
        limit: 0,
        ...(after
          ? { direction: "after", cursor: after }
          : { direction: "tail" }),
      });
      if (page.error) throw new Error(page.error);
      const all = page.entries.filter(
        (row) => !after || row.seqEnd > after.seq,
      );
      const rows = wholeRows(all, turnEnded);
      const open = all.slice(rows.length)[0]?.item;
      unfinished = open?.type === "assistant_message" ? open.text : "";
      const last = rows.at(-1);
      if (last) after = { epoch: page.epoch, seq: last.seqEnd };
      return rows.flatMap((row) => coverAll(toStep(row.item)) ?? []);
    },
    unfinished: () => unfinished,
    async reconnect() {
      await client.close();
      await connect();
    },
    async close() {
      await client.close();
    },
  };
}
