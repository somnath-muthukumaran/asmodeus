// The only place that talks to the library's service. Everything that leaves
// here is in our own shapes.
import { randomUUID } from "node:crypto";
import { DaemonClient } from "@getpaseo/client/internal/daemon-client";
import type { Effort, Model, Outcome, StepBody, ToolKey } from "./types.ts";
import type { Counts } from "./usage.ts";

export type ServiceEvent =
  | { type: "moved" }
  | { type: "usage"; counts: Counts }
  | { type: "question"; text: string }
  | { type: "turnEnd"; outcome: Outcome; reason?: string; counts?: Counts };

export interface ListedModel extends Model {
  isDefault: boolean;
  efforts: string[];
}

export interface Service {
  models(folder: string): Promise<ListedModel[]>;
  open(chat: { folder: string; model: string; effort?: Effort }): Promise<void>;
  send(text: string): Promise<void>;
  cancel(): Promise<void>;
  /** The steps the service has recorded since the last call. */
  news(): Promise<StepBody[]>;
  reconnect(): Promise<void>;
  close(): Promise<void>;
}

// How each tool is told to act without asking: the closed space holds it.
const modes: Record<ToolKey, string> = {
  claude: "bypassPermissions",
  codex: "full-access",
  opencode: "build",
};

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
      ...(detail.output ? { output: detail.output } : {}),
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
 * The library lets a row of text grow while the tool writes. This gives only
 * what is new in a row since it was last seen.
 */
export function newText() {
  let seen: { start: number; text: string } | undefined;
  return (start: number, step: StepBody): StepBody | undefined => {
    if (step.type !== "text" && step.type !== "thinking") return step;
    const { text } = step;
    const known =
      seen?.start === start && text.startsWith(seen.text) ? seen.text : "";
    seen = { start, text };
    const rest = text.slice(known.length);
    return rest ? { ...step, text: rest } : undefined;
  };
}

export async function connectService(
  daemon: { url: string; password: string },
  tool: ToolKey,
  emit: (event: ServiceEvent) => void,
): Promise<Service> {
  let agentId: string | undefined;
  let after: { epoch: string; seq: number } | undefined;
  let client: DaemonClient;
  const fresh = newText();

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
      else if (event.type === "permission_requested")
        emit({
          type: "question",
          text: event.request.title ?? event.request.name,
        });
      else if (event.type === "turn_completed")
        emit({
          type: "turnEnd",
          outcome: "done",
          ...(event.usage ? { counts: event.usage } : {}),
        });
      else if (event.type === "turn_canceled")
        emit({ type: "turnEnd", outcome: "stopped" });
      else if (event.type === "turn_failed")
        emit({ type: "turnEnd", outcome: "failed", reason: event.error });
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

  return {
    async models(folder) {
      const listed = await client.listProviderModels(tool, { cwd: folder });
      if (listed.error) throw new Error(listed.error);
      return (listed.models ?? []).map((model) => ({
        key: model.id,
        name: model.label,
        about: model.description ?? "",
        isDefault: model.isDefault === true,
        efforts: (model.thinkingOptions ?? []).map((option) => option.id),
      }));
    },
    async open(chat) {
      const agent = await client.createAgent({
        config: {
          provider: tool,
          cwd: chat.folder,
          model: chat.model,
          modeId: modes[tool],
          ...(chat.effort ? { thinkingOptionId: chat.effort } : {}),
        },
      });
      agentId = agent.id;
      await client.subscribeAgentTimeline(agent.id, () => {}).ready;
    },
    async send(text) {
      await client.sendAgentMessage(agentId as string, text);
    },
    async cancel() {
      await client.cancelAgent(agentId as string);
    },
    async news() {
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
      const rows = page.entries.filter(
        (row) => !after || row.seqEnd > after.seq,
      );
      const last = rows.at(-1);
      if (last) after = { epoch: page.epoch, seq: last.seqEnd };
      return rows.flatMap((row) => {
        const step = toStep(row.item);
        return (step && fresh(row.seqStart, step)) ?? [];
      });
    },
    async reconnect() {
      await client.close();
      await connect();
    },
    async close() {
      await client.close();
    },
  };
}
