// The two requests of the runner for messages.
import type { ErrorCode, RuleVersions, ToolHere } from "@asmodeus/contracts";
import { Away, Refused } from "../jobs/server.ts";
import type { MessageAnswer, MessageWork, TakeMessage } from "./types.ts";

export function createMessageClient(options: {
  url: string;
  session: () => Promise<string>;
  versions: RuleVersions;
}) {
  const send = async <T>(
    path: string,
    body?: unknown,
    token?: string,
  ): Promise<T | undefined> => {
    let response: Response;
    let text: string;
    try {
      response = await fetch(new URL(path, options.url), {
        method: body ? "POST" : "GET",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${(await options.session()).trim()}`,
          ...(token ? { "Job-Token": token } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
        redirect: "error",
        signal: AbortSignal.timeout(20_000),
      });
      text = await response.text();
    } catch {
      // What fetch says can quote a header.
      throw new Away("The server cannot be reached.");
    }
    if (response.status === 204) return undefined;
    let answer: { code?: ErrorCode; message?: string } | undefined;
    try {
      answer = JSON.parse(text);
    } catch {}
    if (response.ok && answer) return answer as T;
    if (response.status >= 500 || response.status === 401 || !answer?.code)
      throw new Away(`The server answered with ${response.status}.`);
    throw new Refused(answer.code, answer.message ?? "Refused.");
  };
  return {
    waits: async () =>
      (await send<{ waiting: boolean }>("/messages/waiting"))?.waiting === true,
    take: (tools: ToolHere[]) =>
      send<MessageWork>("/messages/take", {
        versions: options.versions,
        tools,
      } satisfies TakeMessage),
    async answer(id: string, token: string, body: MessageAnswer) {
      await send(`/messages/${encodeURIComponent(id)}/answer`, body, token);
    },
  };
}

export type MessageClient = ReturnType<typeof createMessageClient>;
