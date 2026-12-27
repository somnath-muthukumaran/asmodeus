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
      if (!answer.ok) {
        const no = value as Partial<ServerError> | undefined;
        throw new ApiError(
          no?.code,
          no?.message ?? `The server answered ${answer.status}.`,
        );
      }
      return value as T;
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
