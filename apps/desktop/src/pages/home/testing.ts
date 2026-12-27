// A made-up server and session, for the tests of the Home page.
import type { Chat, Event, Message } from "@asmodeus/contracts";
import { type Api, ApiError } from "../../app/api.ts";
import { connectionOf } from "../../lib/connection.ts";
import { Outbox } from "../../lib/outbox.ts";
import type { Session } from "../../lib/session.ts";

export const today = new Date(2026, 2, 10, 14, 0);

const ago = (minutes: number) =>
  new Date(today.getTime() - minutes * 60_000).toISOString();

const stored = (id: string, minutes: number) => ({
  id,
  revision: 1,
  createdAt: ago(minutes),
  updatedAt: ago(minutes),
});

export const chat = (n: number, part: Partial<Chat> = {}): Chat => ({
  ...stored(`c${n}`, n),
  personId: "p1",
  title: `Chat ${n}`,
  private: !part.appId,
  last: `Said in ${n}`,
  lastAt: ago(n),
  ...part,
});

export const message = (n: number, part: Partial<Message> = {}): Message => ({
  ...stored(`m${n}`, 5),
  chatId: "c1",
  personId: "p1",
  text: `Message ${n}`,
  ...part,
});

export type Sent = {
  method: string;
  path: string;
  body: Record<string, unknown> | undefined;
};

export function made() {
  const hearing = new Set<(event?: Event) => void>();
  const server = {
    chats: [] as Chat[],
    messages: [] as Message[],
    decisions: 0,
    apps: [
      { id: "a1", name: "Green Apples", key: "GA", strategy: "mvp" },
      { id: "a2", name: "Blue Boats", key: "BB", strategy: "mvp" },
    ],
    down: false,
    /** Everything that was written. */
    sent: [] as Sent[],
  };
  const find = (id: string) => {
    const found = server.chats.find((one) => one.id === id);
    if (!found) throw new ApiError("not_found", "This chat does not exist.");
    return found;
  };
  const read = (path: string) => {
    if (path === "/chats") return server.chats.filter((one) => !one.hidden);
    if (path === "/counts") return { decisions: server.decisions };
    if (path === "/apps") return server.apps;
    const [, , id = "", rest] = path.split("/");
    if (!path.startsWith("/chats/")) return [];
    find(id);
    return rest ? server.messages.filter((one) => one.chatId === id) : find(id);
  };
  const write = ({ method, path, body = {} }: Sent) => {
    const [, kind, id = ""] = path.split("/");
    if (method === "DELETE") {
      server.chats = server.chats.filter((one) => one.id !== id);
      return undefined;
    }
    if (method === "PATCH" && kind === "chats") {
      const one = find(id);
      Object.assign(one, body, { revision: one.revision + 1 });
      return { ...one };
    }
    if (path === "/chats") {
      const one = chat(9, {
        title: String(body.text),
        ...(body.appId ? { appId: String(body.appId) } : {}),
      });
      server.chats.unshift(one);
      server.messages.push(message(9, { chatId: one.id, text: one.title }));
      return one;
    }
    const one = message(server.messages.length + 1, {
      chatId: id,
      text: String(body.text),
    });
    server.messages.push(one);
    return one;
  };
  const api = {
    request: async (
      path: string,
      { method = "GET", body }: Partial<Sent> = {},
    ) => {
      if (server.down) {
        throw new ApiError("internal", "The server does not answer.");
      }
      if (method === "GET") return structuredClone(read(path));
      server.sent.push({ method, path, body });
      return write({ method, path, body });
    },
  } as unknown as Api;

  const outbox = new Outbox(api, "p1", () => {});
  outbox.start();
  const session: Session = {
    api,
    outbox,
    connection: { state: "online" },
    listen: (hear) => {
      hearing.add(hear);
      return () => hearing.delete(hear);
    },
    last: new Map(),
  };
  const cut = (): Session => ({
    ...session,
    connection: connectionOf({ online: false, server: false, alone: false }),
  });
  /** An event of the server, and the time for more of them. */
  const happened = async (object: Event["object"]) => {
    for (const hear of hearing) hear({ object } as Event);
    await new Promise((done) => setTimeout(done, 150));
  };
  return { server, session, cut, happened };
}
