import type { Error as ServerError } from "@asmodeus/contracts";

/** What the server answered when it said no. */
export class ApiError extends Error {
  readonly code: ServerError["code"] | undefined;
  /** What the server has, when somebody else saved first. */
  readonly saved: unknown;

  constructor(
    code: ServerError["code"] | undefined,
    message: string,
    saved?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.saved = saved;
  }
}

function answerOf<T>(status: number, value: unknown): T {
  if (status >= 200 && status < 300) return value as T;
  const no = value as (Partial<ServerError> & { saved?: unknown }) | undefined;
  throw new ApiError(
    no?.code,
    no?.message ?? `The server answered ${status}.`,
    no?.saved,
  );
}

export type Api = ReturnType<typeof createApi>;

/** Milliseconds after which a request counts as not answered. */
const patience = 30_000;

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
        // Without a network a request may hang and never fail.
        signal: AbortSignal.timeout(patience),
      });
      const text = await answer.text();
      let value: unknown;
      try {
        value = text ? JSON.parse(text) : undefined;
      } catch (reason) {
        // An answer that broke off is none, but a page of a proxy says no.
        if (answer.ok) throw reason;
      }
      return answerOf<T>(answer.status, value);
    },

    /** The whole address of a path that needs no session. */
    at: (path: string) => `${url}${path}`,

    /**
     * Reads a file, which only the signed in app may. One that the server makes
     * first may take longer.
     */
    async blob(path: string, wait = patience): Promise<Blob> {
      const answer = await fetch(`${url}${path}`, {
        headers: { Authorization: `Bearer ${secret}` },
        signal: AbortSignal.timeout(wait),
      });
      if (!answer.ok) {
        return answerOf<Blob>(
          answer.status,
          await answer.json().catch(() => undefined),
        );
      }
      return answer.blob();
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
