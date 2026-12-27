import type { Error as ServerError } from "@asmodeus/contracts";

/** What the server answered when it said no. */
export class ApiError extends Error {
  readonly code: ServerError["code"] | undefined;

  constructor(code: ServerError["code"] | undefined, message: string) {
    super(message);
    this.name = "ApiError";
    this.code = code;
  }
}

function answerOf<T>(status: number, value: unknown): T {
  if (status >= 200 && status < 300) return value as T;
  const no = value as Partial<ServerError> | undefined;
  throw new ApiError(no?.code, no?.message ?? `The server answered ${status}.`);
}

export type Api = ReturnType<typeof createApi>;

/**
 * The requests to the server of the app. The secret stays in this closure: it
 * goes into no storage, address or error.
 */
export function createApi(url: string, secret: string) {
  return {
    async request<T>(
      path: string,
      { method = "GET", body }: { method?: string; body?: unknown } = {},
    ): Promise<T> {
      const answer = await fetch(`${url}${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${secret}`,
          ...(body !== undefined && { "Content-Type": "application/json" }),
        },
        ...(body !== undefined && { body: JSON.stringify(body) }),
      });
      const value: unknown = await answer.json().catch(() => undefined);
      return answerOf<T>(answer.status, value);
    },

    /** Sends a file as it is. `fetch` cannot say how much of it has gone. */
    upload<T>(
      path: string,
      file: Blob,
      onProgress: (percent: number) => void,
      signal: AbortSignal,
    ): Promise<T> {
      return new Promise((done, failed) => {
        const request = new XMLHttpRequest();
        request.open("POST", `${url}${path}`);
        request.setRequestHeader("Authorization", `Bearer ${secret}`);
        request.setRequestHeader("Content-Type", "application/octet-stream");
        request.upload.onprogress = ({ loaded, total }) => {
          if (total) onProgress((loaded / total) * 100);
        };
        request.onload = () => {
          try {
            done(answerOf<T>(request.status, JSON.parse(request.responseText)));
          } catch (reason) {
            failed(reason);
          }
        };
        request.onerror = () => failed(new TypeError("No answer."));
        request.onabort = () => failed(signal.reason);
        signal.addEventListener("abort", () => request.abort(), { once: true });
        request.send(file);
      });
    },

    /**
     * Every change as it happens. A browser cannot set headers here, so the
     * session goes in the protocols.
     */
    live: () =>
      new WebSocket(`${url.replace(/^http/, "ws")}/live`, [
        "asmodeus",
        `bearer.${secret}`,
      ]),
  };
}
