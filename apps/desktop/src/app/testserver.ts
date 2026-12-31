// A made-up server and browser for the tests: fetch and WebSocket are replaced.
import {
  type AccessTable,
  accessDefaults,
  type Counts,
  type General,
  type Me,
  type Role,
} from "@asmodeus/contracts";
import { act, cleanup } from "@testing-library/react";
import { vi } from "vitest";

export const table = (): AccessTable =>
  Object.fromEntries(
    accessDefaults.features.map((f) => [f.key, { ...f.default }]),
  );

export const person = (
  roles: Role[],
  { id = "p1", alone = false, access = table(), organisation = true } = {},
): Me => ({
  person: {
    id,
    name: "Robin Vale",
    email: "robin@example.test",
    roles,
    status: "active",
    appIds: [],
    revision: 1,
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
  } as Me["person"],
  alone,
  access,
  ...(organisation && {
    organisation: { id: "o1", name: "Acme Works", shortName: "AW" },
  }),
});

export class Socket {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSED = 3;
  static all: Socket[] = [];
  readyState = 0;
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  url: string;
  protocols: string[];

  constructor(url: string, protocols: string[]) {
    this.url = url;
    this.protocols = protocols;
    Socket.all.push(this);
    queueMicrotask(() => {
      if (server.down || server.gate) return this.close();
      this.readyState = 1;
      this.onopen?.();
    });
  }

  close() {
    if (this.readyState === 3) return;
    this.readyState = 3;
    queueMicrotask(() => this.onclose?.());
  }
}

export const server = {
  me: person(["owner"]),
  counts: { decisions: 0, agents: 0, decisionsByApp: {} } as Counts,
  /** What other paths answer, by path and query. Without one it is an empty list. */
  answers: {} as Record<string, unknown>,
  down: false,
  /** Why nobody may come in yet. */
  gate: undefined as { status: number; code: string } | undefined,
  /** Every path that was asked for. */
  asked: [] as string[],
  headers: [] as unknown[],
};

/** An event of the server, and the time the app waits for more of them. */
export async function happened(object: string) {
  await act(async () => {
    Socket.all.at(-1)?.onmessage?.({ data: JSON.stringify({ object }) });
    await new Promise((done) => setTimeout(done, 150));
  });
}

const nothing = { lines: 0, notKnown: 0, usd: 0 };
const noUsage = {
  tools: [],
  agents: [],
  today: nothing,
  month: { sum: nothing, over: false },
};

/** What stands for a path that a test says nothing about. */
const usual: Record<string, unknown> = {
  "/usage": noUsage,
  "/move": { step: "none", back: false },
  "/organisation": {
    revision: 1,
    name: "Acme Works",
    shortName: "AW",
    ownerIds: ["p1"],
    timeZone: "UTC",
    workDays: ["monday"],
    currency: "USD",
    signedInDays: 30,
    logTime: "90 days",
    storage: "local",
    ways: { ways: [], days: 30 },
    repositories: [],
  } satisfies General,
};

export const secret = "5ec7e7".repeat(10);

/** Sets up the server and an empty browser for one test. */
export function start(at = "/") {
  cleanup();
  Object.assign(server, {
    me: person(["owner"]),
    counts: { decisions: 0, agents: 0, decisionsByApp: {} },
    answers: {},
    down: false,
    gate: undefined,
    asked: [],
    headers: [],
  });
  Socket.all = [];
  localStorage.clear();
  sessionStorage.clear();
  history.replaceState(null, "", at);
  for (const name of [...document.documentElement.getAttributeNames()]) {
    document.documentElement.removeAttribute(name);
  }
  vi.stubGlobal("WebSocket", Socket);
  vi.stubGlobal("fetch", async (url: string, init: { headers: unknown }) => {
    const { pathname: path, search } = new URL(url);
    server.asked.push(path);
    server.headers.push(init.headers);
    if (server.down) throw new TypeError("no connection");
    if (path === "/me" && server.gate) {
      const { status, code } = server.gate;
      return new Response(JSON.stringify({ code, message: "No." }), { status });
    }
    const body =
      path === "/me"
        ? server.me
        : path === "/counts"
          ? server.counts
          : (server.answers[path + search] ??
            server.answers[path] ??
            usual[path] ??
            []);
    return new Response(JSON.stringify(body));
  });
}

// What Radix expects from a browser and jsdom does not have.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
if (typeof Element !== "undefined") {
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.releasePointerCapture ??= () => {};
  Element.prototype.scrollIntoView ??= () => {};
  // jsdom lays nothing out, so it keeps no scroll place of its own.
  const places = new WeakMap<Element, number>();
  Object.defineProperty(Element.prototype, "scrollTop", {
    configurable: true,
    get(this: Element) {
      return places.get(this) ?? 0;
    },
    set(this: Element, value: number) {
      places.set(this, value);
    },
  });
}
