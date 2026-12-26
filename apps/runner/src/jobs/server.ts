// The requests of the runner to the server.
import type {
  CommandAnswer,
  ErrorCode,
  JobDelivery,
  JobKept,
  JobMaterial,
  NewBriefing,
  RenewJob,
  RuleVersions,
  TakeJob,
  ToolsHere,
} from "@asmodeus/contracts";
import type { Report } from "./state.ts";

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
  ): Promise<T | undefined> => {
    let response: Response;
    let text: string;
    try {
      response = await fetch(new URL(path, url), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${(await options.session()).trim()}`,
          ...(token ? { "Job-Token": token } : {}),
        },
        body: JSON.stringify(body),
        redirect: "error",
        signal: AbortSignal.timeout(20_000),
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
  const job = (id: string) => `/jobs/${encodeURIComponent(id)}`;
  return {
    material: (jobId: string, token: string, here: ToolsHere) =>
      post<JobMaterial>(
        `${job(jobId)}/material`,
        here,
        token,
      ) as Promise<JobMaterial>,
    keepBriefing: (jobId: string, token: string, body: NewBriefing) =>
      post(`${job(jobId)}/briefings`, body, token),
    take: (computer: string, working: string[]) =>
      post<JobDelivery>("/jobs/take", {
        computer,
        working,
        versions,
      } satisfies TakeJob),
    /** `read` is how many messages the agent has read. */
    renew: (jobId: string, delivery: number, token: string, read?: number) =>
      post<JobKept>(
        `${job(jobId)}/renew`,
        {
          delivery,
          versions,
          ...(read ? { read } : {}),
        } satisfies RenewJob,
        token,
      ) as Promise<JobKept>,
    report: ({ send, body, token }: Report) =>
      post<CommandAnswer>(
        `/commands/${send}`,
        send === "hand-in" ? { ...body, versions } : body,
        token,
      ) as Promise<CommandAnswer>,
  };
}

export type ServerClient = ReturnType<typeof createServerClient>;
