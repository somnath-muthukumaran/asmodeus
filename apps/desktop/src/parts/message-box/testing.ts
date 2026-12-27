// A made-up server and session, for the tests of the message box.
import type { Attachment, Event, Me } from "@asmodeus/contracts";
import { type Api, ApiError } from "../../app/api.ts";
import { person } from "../../app/testserver.ts";
import { connectionOf } from "../../lib/connection.ts";
import { Outbox } from "../../lib/outbox.ts";
import type { Session } from "../../lib/session.ts";

export const me: Me = person(["developer"]);
me.person.tools = [
  {
    tool: "claude",
    ready: true,
    usedUp: false,
    models: { small: "small-1", standard: "big-1", strong: "big-1" },
    efforts: { "big-1": ["low", "high"] },
  },
  {
    tool: "codex",
    ready: true,
    usedUp: true,
    models: { standard: "other-1" },
    efforts: { "other-1": ["low"] },
  },
];

export type Asked = {
  method: string;
  path: string;
  body: Record<string, unknown> | undefined;
};

export function made(hold?: Promise<void>) {
  const hearing = new Set<(event?: Event) => void>();
  const server = {
    asked: [] as Asked[],
    /** What a path answers. */
    answers: {} as Record<string, unknown>,
    /** Waiting files. */
    files: [] as Attachment[],
    /** The next writing is refused with this. */
    no: undefined as ApiError | undefined,
    /** Writing gets no answer until this is called. */
    hold,
    uploadFails: false,
  };
  const file = (name: string): Attachment =>
    ({
      id: `f-${name}`,
      kind: "file",
      name,
      size: 10,
      forAgent: true,
    }) as Attachment;

  const api = {
    request: async (
      path: string,
      { method = "GET", body }: Partial<Asked> = {},
    ) => {
      if (method === "GET") {
        if (path.startsWith("/attachments?")) return [...server.files];
        return server.answers[path] ?? [];
      }
      server.asked.push({ method, path, body });
      await server.hold;
      const no = server.no;
      server.no = undefined;
      if (no) throw no;
      const ids = (body?.attachmentIds ?? []) as string[];
      server.files = server.files.filter((f) => !ids.includes(f.id));
      if (path === "/attachments/link") {
        const one = { ...file(String(body?.link)), kind: "link" as const };
        server.files.push(one);
        return one;
      }
      return { id: "new" };
    },
    upload: async (path: string, sent: File) => {
      if (server.uploadFails) {
        throw new ApiError("invalid", "This file is empty.");
      }
      const one = file(sent.name);
      server.asked.push({ method: "UPLOAD", path, body: undefined });
      server.files.push(one);
      return one;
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
  const happened = async (object: Event["object"]) => {
    for (const hear of hearing) hear({ object } as Event);
    await new Promise((done) => setTimeout(done, 150));
  };
  return { server, session, cut, happened, file };
}

export type World = ReturnType<typeof made>;
