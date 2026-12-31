// Made-up cards, news and a session, for the tests of the Inbox.
import {
  type Decision,
  type DecisionKind,
  type Event,
  type Inbox,
  type InboxCard,
  type InboxItem,
  type InboxNews,
  type NoticesTaken,
  type NotificationSettings,
  type NotificationView,
  notificationDefaults,
  type PersonShort,
  type Role,
} from "@asmodeus/contracts";
import { type Api, ApiError } from "../../app/api.ts";
import type { Connection } from "../../lib/connection.ts";
import type { Outbox } from "../../lib/outbox.ts";
import type { Session } from "../../lib/session.ts";

export const now = new Date(2026, 2, 10, 14, 0);
export const ago = (minutes: number) =>
  new Date(now.getTime() - minutes * 60_000).toISOString();

export const people: PersonShort[] = (
  [
    ["p1", "Robin", ["owner", "developer"]],
    ["p2", "Kim", ["qa"]],
    ["p3", "Noa", ["product"]],
    ["p4", "Ari", ["lead"]],
    ["p5", "Uli", ["developer"]],
  ] as [string, string, Role[]][]
).map(([id, name, roles]) => ({ id, name, roles, status: "active" }));

export const thing = (
  id: string,
  title: string,
  part: Partial<InboxItem> = {},
): InboxItem => ({
  kind: "ticket",
  id,
  title,
  number: `GA-${id}`,
  state: "in_test",
  appId: "a1",
  ownerId: "p1",
  ...part,
});

type Made = Partial<Decision> & {
  /** Minutes since it was opened, and since it was answered. */
  waited?: number;
  since?: number;
  waits?: string[];
};

export function card(
  id: string,
  kind: DecisionKind,
  item: InboxItem,
  { waited = 10, since = 5, waits = ["p1"], ...part }: Made = {},
): InboxCard {
  return {
    item,
    openedAt: ago(waited),
    waitsForIds: waits,
    decision: {
      id,
      revision: 1,
      createdAt: ago(waited),
      updatedAt: ago(since),
      kind,
      appId: item.appId ?? "",
      itemKind: item.kind,
      itemId: item.id,
      question: `Question ${id}?`,
      reason: `Reason ${id}.`,
      facts: [],
      versions: [],
      commits: [],
      rule: "one is enough",
      mayDecide: ["developer"],
      signatures: [],
      afterYes: "",
      afterNo: "",
      state: "waiting",
      ...part,
    },
  };
}

export const signed = (personId: string, role: Role = "developer") => ({
  personId,
  role,
  at: ago(5),
});

export const news = (
  kind: InboxNews["kind"],
  item: InboxItem,
  part: Partial<InboxNews> = {},
): InboxNews => ({ kind, item, at: ago(4), ...part });

const view = (): NotificationView => ({
  ...structuredClone(notificationDefaults),
  sendsEmail: false,
});

export function made(connection: Connection["state"] = "online") {
  const hearing = new Set<(event?: Event) => void>();
  const server = {
    inbox: { cards: [], news: [] } as Inbox,
    apps: [] as unknown[],
    down: false,
    notifications: view(),
    /** What is to pop up, one after the other. */
    notices: [] as NoticesTaken[],
    asked: [] as { front: boolean }[],
  };
  const session: Session = {
    api: {
      request: async (path: string, sent?: { body?: unknown }) => {
        if (server.down) {
          throw new ApiError("internal", "The server does not answer.");
        }
        // A new object each time, as from a server.
        if (path === "/inbox") return { ...server.inbox };
        if (path === "/notices/take") {
          server.asked.push(sent?.body as { front: boolean });
          return server.notices.shift() ?? {};
        }
        if (path === "/notifications") {
          const body = sent?.body as NotificationSettings | undefined;
          for (const e of server.notifications.events) {
            Object.assign(
              e,
              body?.events.find((one) => one.key === e.key),
            );
          }
          return { ...server.notifications };
        }
        return path === "/people" ? people : server.apps;
      },
    } as unknown as Api,
    connection: { state: connection },
    outbox: {} as Outbox,
    listen: (hear) => {
      hearing.add(hear);
      return () => hearing.delete(hear);
    },
    last: new Map(),
  };
  /** An event of the server, and the time for more of them. */
  const happened = async (object: Event["object"]) => {
    for (const hear of hearing) hear({ object } as Event);
    await new Promise((done) => setTimeout(done, 150));
  };
  return { server, session, happened };
}
