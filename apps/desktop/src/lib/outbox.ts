// Every action goes through here. It is written down before it is sent and
// crossed out when the server has answered. When the answer gets lost, the same
// action is sent again: the server knows its commandId and does it only once.
import { type Api, ApiError } from "../app/api.ts";

export type Action = {
  id: string;
  method: "POST" | "PATCH" | "PUT" | "DELETE";
  path: string;
  body?: Record<string, unknown> | undefined;
  /** What it is, for a message: "The note on PAY-131". */
  what: string;
  /** It may have reached the server already. */
  sent?: boolean;
};

type Ends = { done: (value: unknown) => void; failed: (why: unknown) => void };

/** Works also where the page is no secure context, unlike `randomUUID`. */
export function newId(): string {
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = ((b[6] as number) & 0x0f) | 0x40;
  b[8] = ((b[8] as number) & 0x3f) | 0x80;
  const hex = Array.from(b, (n) => n.toString(16).padStart(2, "0")).join("");
  return hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5");
}

/** Milliseconds until the next try, while the live connection still stands. */
const again = 5000;

export class Outbox {
  private readonly waiting: Action[];
  private readonly ends = new Map<string, Ends>();
  private busy = false;
  private on = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private readonly listeners = new Set<() => void>();
  private readonly api: Api;
  private readonly key: string;
  private readonly late: (action: Action, why?: unknown) => void;

  /** `late` hears of actions from before the app was closed. */
  constructor(
    api: Api,
    person: string,
    late: (action: Action, why?: unknown) => void,
  ) {
    this.api = api;
    this.key = `asmodeus.outbox.${person}`;
    this.late = late;
    try {
      this.waiting = JSON.parse(localStorage.getItem(this.key) ?? "[]");
    } catch {
      this.waiting = [];
    }
  }

  /** How many have no answer yet. */
  readonly size = () => this.waiting.length;

  readonly subscribe = (changed: () => void) => {
    this.listeners.add(changed);
    return () => this.listeners.delete(changed);
  };

  /**
   * A command, or something new. Resolves with the answer, also after a break
   * in the connection. Rejects only when the server said no.
   */
  command<T>(path: string, body: Record<string, unknown>, what: string) {
    const id = newId();
    return this.add<T>({
      id,
      method: "POST",
      path,
      body: { ...body, commandId: id },
      what,
    });
  }

  /** A change of fields, with the revision that the person has seen. */
  change<T>(
    path: string,
    body: Record<string, unknown> & { revision: number },
    what: string,
  ) {
    return this.add<T>({ id: newId(), method: "PATCH", path, body, what });
  }

  private add<T>(action: Action): Promise<T> {
    return new Promise<T>((done, failed) => {
      this.ends.set(action.id, { done: done as Ends["done"], failed });
      this.waiting.push(action);
      this.keep();
      void this.flush();
    });
  }

  /** Sends what waits, one after the other, in the order it was done. */
  readonly flush = async () => {
    if (this.busy || !this.on) return;
    this.busy = true;
    clearTimeout(this.timer);
    try {
      for (let next = this.waiting[0]; next; next = this.waiting[0]) {
        if (!(await this.send(next))) {
          if (this.on) this.timer = setTimeout(this.flush, again);
          return;
        }
      }
    } finally {
      this.busy = false;
    }
  };

  /** False when there was no answer, so that it stays and waits. */
  private async send(action: Action): Promise<boolean> {
    const repeated = action.sent;
    if (!repeated) {
      action.sent = true;
      this.keep();
    }
    let value: unknown;
    let why: unknown;
    try {
      const { method, body, path } = action;
      value = await this.api.request(path, { method, body });
    } catch (reason) {
      if (!answered(reason)) return false;
      if (repeated && isDone(action, reason)) value = reason.saved;
      else why = reason;
    }
    if (!this.on) return false;
    this.waiting.splice(this.waiting.indexOf(action), 1);
    this.keep();
    const ends = this.ends.get(action.id);
    this.ends.delete(action.id);
    if (!ends) {
      if (why && action.body)
        this.keepRefused([...this.refused(), action.body]);
      this.late(action, why);
    } else if (why) ends.failed(why);
    else ends.done(value);
    return true;
  }

  private keep() {
    try {
      if (this.waiting.length) {
        localStorage.setItem(this.key, JSON.stringify(this.waiting));
      } else localStorage.removeItem(this.key);
    } catch {
      // Then it waits only as long as the app is open.
    }
    for (const changed of this.listeners) changed();
  }

  private refused(): Record<string, unknown>[] {
    try {
      return JSON.parse(localStorage.getItem(`${this.key}.refused`) ?? "[]");
    } catch {
      return [];
    }
  }

  /**
   * Whether the server said no to this one after the app was closed and opened
   * again. Asked once: then it is forgotten.
   */
  readonly wasRefused = (is: (body: Record<string, unknown>) => boolean) => {
    const all = this.refused();
    const rest = all.filter((body) => !is(body));
    if (rest.length === all.length) return false;
    this.keepRefused(rest);
    return true;
  };

  private keepRefused(all: Record<string, unknown>[]) {
    try {
      // The last few are enough.
      localStorage.setItem(
        `${this.key}.refused`,
        JSON.stringify(all.slice(-20)),
      );
    } catch {
      // Then only the message has said it.
    }
  }

  start() {
    this.on = true;
    void this.flush();
  }

  /** The person or the server is another one now. What waits stays written down. */
  end() {
    this.on = false;
    clearTimeout(this.timer);
  }
}

/**
 * Without an answer nobody knows whether it was done. A proxy without a server
 * behind it is no answer, and neither is a session that ended: both come back.
 */
const answered = (reason: unknown): reason is ApiError =>
  reason instanceof ApiError &&
  reason.code !== undefined &&
  reason.code !== "not_signed_in";

/**
 * A change that is sent a second time meets its own first one: the server says
 * that somebody saved in between, and what it has is what was sent.
 */
function isDone({ method, body = {} }: Action, reason: ApiError): boolean {
  if (method !== "PATCH" || reason.code !== "conflict" || !reason.saved) {
    return false;
  }
  const saved = reason.saved as Record<string, unknown>;
  return Object.entries(body).every(
    ([name, value]) =>
      name === "revision" ||
      JSON.stringify(saved[name]) === JSON.stringify(value),
  );
}
