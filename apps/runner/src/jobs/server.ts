// The requests of the runner to the server.
import type {
  ByHandAnswer,
  ByHandReport,
  ChangedFile,
  CommandAnswer,
  ErrorCode,
  FilePatch,
  JobDelivery,
  JobKept,
  JobMaterial,
  JobsByHand,
  NewBriefing,
  NewCheckpoint,
  NewRunSteps,
  RenewJob,
  RuleVersions,
  RunStep,
  RunStepsKept,
  TakeJob,
  TestPicture,
  ToolsHere,
} from "@asmodeus/contracts";
import type { Report } from "./state.ts";

export type { ChangedFile, FilePatch, NewCheckpoint, NewRunSteps, RunStep };

/** The server answered and does not do it. */
export class Refused extends Error {
  code: ErrorCode;
  constructor(code: ErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}

/** The server cannot be reached, or cannot answer now. Worth another try. */
export class Away extends Error {}

export function createServerClient(options: {
  url: string;
  /** Read again for each request, because the server can make a new one. */
  session: () => Promise<string>;
  versions: RuleVersions;
}) {
  const { url, versions } = options;
  const post = async <T>(
    path: string,
    body: unknown,
    token?: string,
    signal = AbortSignal.timeout(20_000),
  ): Promise<T | undefined> => {
    const file = body instanceof Uint8Array;
    let response: Response;
    let text: string;
    try {
      response = await fetch(new URL(path, url), {
        method: "POST",
        headers: {
          "Content-Type": file
            ? "application/octet-stream"
            : "application/json",
          Authorization: `Bearer ${(await options.session()).trim()}`,
          ...(token ? { "Job-Token": token } : {}),
        },
        body: file ? (body as Uint8Array<ArrayBuffer>) : JSON.stringify(body),
        redirect: "error",
        signal,
      });
      text = await response.text();
    } catch {
      throw new Away("The server cannot be reached.");
    }
    if (response.status === 204) return undefined;
    let answer: { code?: ErrorCode; message?: string } | undefined;
    try {
      answer = JSON.parse(text);
    } catch {}
    if (response.ok && answer) return answer as T;
    // Without a session nobody knows yet if the work is taken.
    if (response.status >= 500 || response.status === 401 || !answer?.code)
      throw new Away(`The server answered with ${response.status}.`);
    throw new Refused(answer.code, answer.message ?? "Refused.");
  };
  /** Reads a file. Undefined when the server does not give it. */
  const bytes = async (path: string, token: string) => {
    let response: Response;
    let content: Uint8Array;
    try {
      response = await fetch(new URL(path, url), {
        headers: {
          Authorization: `Bearer ${(await options.session()).trim()}`,
          "Job-Token": token,
        },
        redirect: "error",
        signal: AbortSignal.timeout(60_000),
      });
      content = new Uint8Array(await response.arrayBuffer());
    } catch {
      throw new Away("The server cannot be reached.");
    }
    if (response.ok) return content;
    // Removed, or no longer for the agent, since the material was asked for.
    if (response.status === 404) return undefined;
    if (response.status >= 500 || response.status === 401)
      throw new Away(`The server answered with ${response.status}.`);
    throw new Refused("wrong_step", "The file cannot be read.");
  };
  const job = (id: string) => `/jobs/${encodeURIComponent(id)}`;
  return {
    material: (jobId: string, token: string, here: ToolsHere) =>
      post<JobMaterial>(
        `${job(jobId)}/material`,
        here,
        token,
      ) as Promise<JobMaterial>,
    /** Only for a run that writes nothing and has no open network. */
    file: (jobId: string, token: string, attachmentId: string) =>
      bytes(
        `${job(jobId)}/file?attachmentId=${encodeURIComponent(attachmentId)}`,
        token,
      ),
    keepBriefing: (jobId: string, token: string, body: NewBriefing) =>
      post(`${job(jobId)}/briefings`, body, token),
    /** A picture that the tests made, as the file itself. */
    keepPicture: (
      jobId: string,
      token: string,
      delivery: number,
      name: string,
      bytes: Uint8Array,
      signal: AbortSignal,
    ) =>
      post<TestPicture>(
        `${job(jobId)}/pictures?${new URLSearchParams({ delivery: `${delivery}`, name })}`,
        bytes,
        token,
        signal,
      ) as Promise<TestPicture>,
    keepCheckpoint: (jobId: string, token: string, body: NewCheckpoint) =>
      post(`${job(jobId)}/checkpoints`, body, token),
    keepRunSteps: (jobId: string, token: string, body: NewRunSteps) =>
      post<RunStepsKept>(
        `${job(jobId)}/steps`,
        body,
        token,
      ) as Promise<RunStepsKept>,
    take: (computer: string, working: string[]) =>
      post<JobDelivery>("/jobs/take", {
        computer,
        working,
        versions,
      } satisfies TakeJob),
    /** `read` is how many messages the agent has read. */
    renew: (
      jobId: string,
      delivery: number,
      token: string,
      read?: number,
      now?: Pick<RenewJob, "doing" | "usage" | "draft" | "worksOn">,
    ) =>
      post<JobKept>(
        `${job(jobId)}/renew`,
        {
          delivery,
          versions,
          ...(read ? { read } : {}),
          ...now,
        } satisfies RenewJob,
        token,
      ) as Promise<JobKept>,
    /** What this person has taken over on this computer. */
    byHand: async (computer: string) =>
      (await post<JobsByHand>("/jobs/by-hand", { computer }))?.jobs ?? [],
    reportByHand: (jobId: string, body: ByHandReport) =>
      post<ByHandAnswer>(
        `${job(jobId)}/by-hand`,
        body,
      ) as Promise<ByHandAnswer>,
    report: ({ send, body, token }: Report) =>
      post<CommandAnswer>(
        `/commands/${send}`,
        send === "hand-in" ? { ...body, versions } : body,
        token,
      ) as Promise<CommandAnswer>,
  };
}

export type ServerClient = ReturnType<typeof createServerClient>;
