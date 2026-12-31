// The two requests of the runner for messages.
import type {
  ConnectionReport,
  ConnectionWork,
  DesignFolder,
  DesignsWanted,
  DesignWrite,
  ErrorCode,
  FiledDocument,
  FiledReport,
  OpeningReport,
  OpeningWork,
  ReadSoFar,
  Repository,
  RuleVersions,
  ToolCheckResult,
  ToolHere,
  ToolsToCheck,
} from "@asmodeus/contracts";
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
    method = body ? "POST" : "GET",
  ): Promise<T | undefined> => {
    let response: Response;
    let text: string;
    try {
      response = await fetch(new URL(path, options.url), {
        method,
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
    /** The next thing to do with code, given out once. */
    takeConnection: () =>
      send<ConnectionWork>("/connections/take", undefined, undefined, "POST"),
    async reportConnection(id: string, body: ConnectionReport) {
      await send(
        `/connections/${encodeURIComponent(id)}/report`,
        body,
        undefined,
        "PUT",
      );
    },
    /** The next result to open or to end, given out once. */
    takeOpening: () =>
      send<OpeningWork>("/openings/take", undefined, undefined, "POST"),
    async reportOpening(id: string, body: OpeningReport) {
      await send(
        `/openings/${encodeURIComponent(id)}/report`,
        body,
        undefined,
        "PUT",
      );
    },
    /** Which coding tools this computer can give work to. */
    async toolsHere(tools: ToolHere[], unreachable?: string[]) {
      const body = { tools, ...(unreachable ? { unreachable } : {}) };
      await send("/tools-here", body, undefined, "PUT");
    },
    repositories: async () => (await send<Repository[]>("/repositories")) ?? [],
    async repository(id: string) {
      const found = await send<Repository>(
        `/repositories/${encodeURIComponent(id)}`,
      );
      if (!found) throw new Away("The repository was not given.");
      return found;
    },
    /** The signed documents that belong into a repository. */
    filedDocuments: async () =>
      (await send<FiledDocument[]>("/documents/filed")) ?? [],
    async reportFiled(body: FiledReport) {
      await send("/documents/filed", body);
    },
    /** Says which drawn screens stand in a repository, and hears what is missing. */
    reportDesigns: async (id: string, files: DesignFolder) =>
      (await send<DesignsWanted>(
        `/repositories/${encodeURIComponent(id)}/designs`,
        files,
        undefined,
        "PUT",
      )) ?? { fingerprints: [] },
    /** The drawn files that have to be written into the repositories. */
    designWrites: async () =>
      (await send<DesignWrite[]>("/designs/writes")) ?? [],
    async sendDesign(id: string, text: string) {
      await send(`/repositories/${encodeURIComponent(id)}/designs/texts`, {
        text,
      });
    },
    waits: async () =>
      (await send<{ waiting: boolean }>("/messages/waiting"))?.waiting === true,
    take: (tools: ToolHere[]) =>
      send<MessageWork>("/messages/take", {
        versions: options.versions,
        tools,
      } satisfies TakeMessage),
    /** What was found so far. Missing one is no harm. */
    async progress(id: string, token: string, body: ReadSoFar) {
      await send(
        `/messages/${encodeURIComponent(id)}/progress`,
        body,
        token,
        "PUT",
      );
    },
    async answer(id: string, token: string, body: MessageAnswer) {
      await send(`/messages/${encodeURIComponent(id)}/answer`, body, token);
    },
    /** The tools that the person wants to have checked, each given out once. */
    toolsToCheck: async () =>
      (
        await send<ToolsToCheck>(
          "/tool-checks/take",
          undefined,
          undefined,
          "POST",
        )
      )?.tools ?? [],
    async toolChecked(tool: string, body: ToolCheckResult) {
      await send(
        `/tool-checks/${encodeURIComponent(tool)}`,
        body,
        undefined,
        "PUT",
      );
    },
  };
}

export type MessageClient = ReturnType<typeof createMessageClient>;
