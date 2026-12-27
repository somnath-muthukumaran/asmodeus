// Made-up tickets and a session, for the tests of the Tickets page.
import type {
  Event,
  Idea,
  InboxCard,
  PersonShort,
  Release,
  Role,
  Ticket,
  TicketProgress,
} from "@asmodeus/contracts";
import { type Api, ApiError } from "../../app/api.ts";
import type { Connection } from "../../lib/connection.ts";
import type { Outbox } from "../../lib/outbox.ts";
import type { Session } from "../../lib/session.ts";

export const today = new Date(2026, 2, 10, 14, 0);

const stored = (id: string) => ({
  id,
  revision: 1,
  createdAt: "2026-03-01T00:00:00Z",
  updatedAt: "2026-03-01T00:00:00Z",
});

export const people: PersonShort[] = (
  [
    ["p1", "Robin Vale", ["developer"]],
    ["p2", "Kim Sand", ["qa"]],
  ] as [string, string, Role[]][]
).map(([id, name, roles]) => ({ id, name, roles, status: "active" }));

export const ticket = (n: number, part: Partial<Ticket> = {}): Ticket => ({
  ...stored(`t${n}`),
  number: `GA-${n}`,
  appId: "a1",
  ownerId: "p2",
  title: `Ticket ${n}`,
  kind: "feature",
  state: "in_dev",
  parts: [],
  codeAuthorIds: [],
  covers: { points: [], screenIds: [] },
  needsIds: [],
  repositories: [],
  risks: [],
  links: [],
  flags: [],
  ...part,
});

export const release = (n: number, part: Partial<Release> = {}): Release => ({
  ...stored(`r${n}`),
  number: `GA-R${n}`,
  appId: "a1",
  name: `Release ${n}`,
  ownerId: "p1",
  ticketIds: [],
  commits: [],
  state: "planned",
  flags: [],
  ...part,
});

export const idea = (n: number): Idea => ({
  ...stored(`i${n}`),
  number: `IDEA-${n}`,
  appId: "a1",
  ownerId: "p1",
  title: `Idea ${n}`,
  wantedByIds: [],
  state: "in_build",
  flags: [],
});

export const card = (
  id: string,
  ticketId: string,
  waits: string[] = ["p1"],
): InboxCard => ({
  item: { kind: "ticket", id: ticketId, title: "" },
  openedAt: "2026-03-09T00:00:00Z",
  waitsForIds: waits,
  decision: {
    ...stored(id),
    kind: "plan_price",
    appId: "a1",
    itemKind: "ticket",
    itemId: ticketId,
    question: "",
    reason: "",
    facts: [],
    versions: [],
    commits: [],
    rule: "one is enough",
    mayDecide: ["developer"],
    signatures: [],
    afterYes: "",
    afterNo: "",
    state: "waiting",
  },
});

export function made(connection: Connection["state"] = "online") {
  const hearing = new Set<(event?: Event) => void>();
  const server = {
    tickets: [] as Ticket[],
    progress: [] as TicketProgress[],
    cards: [] as InboxCard[],
    releases: [] as Release[],
    ideas: [] as Idea[],
    apps: [
      { id: "a1", name: "Green Apples", key: "GA", strategy: "mvp" },
      { id: "a2", name: "Blue Boats", key: "BB", strategy: "mvp" },
    ],
    /** Paths the person may not read. */
    closed: [] as string[],
    down: false,
    asked: [] as string[],
  };
  const answer: Record<string, () => unknown> = {
    "/tickets": () => [...server.tickets],
    "/ticket-progress": () => server.progress,
    "/inbox": () => ({ cards: server.cards, news: [] }),
    "/releases": () => server.releases,
    "/ideas": () => server.ideas,
    "/people": () => people,
    "/apps": () => server.apps,
  };
  const session: Session = {
    api: {
      request: async (path: string) => {
        server.asked.push(path);
        if (server.down) {
          throw new ApiError("internal", "The server does not answer.");
        }
        if (server.closed.includes(path)) {
          throw new ApiError("not_allowed", "Your role does not see this.");
        }
        return answer[path]?.();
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
