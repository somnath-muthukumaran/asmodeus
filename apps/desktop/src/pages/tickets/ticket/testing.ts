// A made-up server with one ticket, for the tests of its page.
import type {
  Agreement,
  Briefing,
  Decision,
  Document,
  Event,
  GoLiveStep,
  HistoryLine,
  Idea,
  InboxCard,
  ItemEntry,
  MergeEntry,
  Release,
  ReleaseNote,
  RunRow,
  Task,
  Ticket,
  TicketChanges,
  TicketChecks,
  TicketConflict,
  TicketProgress,
} from "@asmodeus/contracts";
import { type Api, ApiError } from "../../../app/api.ts";
import { type Connection, connectionOf } from "../../../lib/connection.ts";
import { Outbox } from "../../../lib/outbox.ts";
import type { Session } from "../../../lib/session.ts";
import { card, idea, people, release, ticket } from "../testing.ts";

export const at = "2026-03-09T10:00:00Z";

export const event = (
  command: Event["command"],
  part: Partial<Event> = {},
): ItemEntry => ({
  at,
  event: {
    event: {
      number: 1,
      revision: 1,
      at,
      actor: { kind: "person", id: "p2" },
      command,
      object: "ticket",
      id: "t1",
      ...part,
    },
  },
});

export const run = (jobId: string, part: Partial<RunRow> = {}): RunRow => ({
  jobId,
  itemKind: "ticket",
  itemId: "t1",
  number: "GA-1",
  title: "Ticket 1",
  appId: "a1",
  stage: "build",
  part: "BE",
  taskNumber: "GA-1-BE.T3",
  size: "standard",
  state: "working",
  since: at,
  tokens: 0,
  priceNotKnown: false,
  maySteer: true,
  mayTakeOver: true,
  mayHandOff: false,
  ...part,
});

export const task = (n: number, part: Partial<Task> = {}): Task => ({
  id: `k${n}`,
  revision: 1,
  createdAt: at,
  updatedAt: at,
  number: `GA-1-BE.T${n}`,
  ticketId: "t1",
  part: "BE",
  repositoryId: "repo1",
  files: [],
  dependsOnIds: [],
  agreementIds: [],
  state: "not_started",
  flags: [],
  ...part,
});

export const decision = (id: string): InboxCard => {
  const made = card(id, "t1");
  made.decision.question = `Question ${id}?`;
  made.decision.kind = "stuck";
  return made;
};

export const entryOf = (of: Decision): ItemEntry => ({ at, decision: of });

export const document = (
  id: string,
  part: Partial<Document> = {},
): Document => ({
  id,
  revision: 1,
  createdAt: at,
  updatedAt: at,
  itemKind: "ticket",
  itemId: "t1",
  type: "ticket_plan",
  version: 1,
  file: "plan.md",
  fingerprint: "f",
  state: "signed",
  facts: [],
  ...part,
});

export type Sent = { path: string; method: string; body: unknown };

export function world(connection: Connection["state"] = "online") {
  const hearing = new Set<(event?: Event) => void>();
  const server = {
    tickets: [
      ticket(1, {
        ownerId: "p1",
        releaseId: "r1",
        ideaId: "i7",
        spend: 9.4,
        limit: 20,
        parts: ["BE"],
      }),
      ticket(2, { title: "Second" }),
    ] as Ticket[],
    progress: [
      {
        ticketId: "t1",
        parts: [{ part: "BE", state: "working", done: 2, tasks: 6 }],
        checks: { passed: 0, failed: 0, total: 8 },
        working: 1,
      },
    ] as TicketProgress[],
    tasks: [] as Task[],
    agreements: [] as Agreement[],
    briefings: [] as Briefing[],
    changes: {
      state: "none",
      findings: [],
      jobs: [],
      protected: [],
      comments: [],
      ruleChanges: [],
      newPackages: [],
      notChecked: [],
      mayRemark: false,
      mayChangeRules: false,
    } as TicketChanges,
    conflict: { mayCheck: false } as TicketConflict,
    /** The answer for one changed file. */
    file: (_: URLSearchParams): unknown => ({}),
    checks: {
      checks: [],
      commits: [],
      running: false,
      mayRunAgain: false,
      mayCheckByHand: false,
      byHandRoles: [],
    } as TicketChecks,
    /** What a picture of the tests holds. */
    picture: new Blob(),
    /** Set when the app still asks before the first work. */
    firstWork: undefined as unknown,
    cards: [] as InboxCard[],
    entries: [] as ItemEntry[],
    runs: [] as RunRow[],
    documents: [] as Document[],
    ideaDocuments: [] as Document[],
    releases: [release(1, { date: "2026-03-08" })] as Release[],
    ideas: [idea(7)] as Idea[],
    /** The merge queue of the app. */
    queue: [] as MergeEntry[],
    history: [] as HistoryLine[],
    note: { lines: [] } as ReleaseNote,
    live: [] as GoLiveStep[],
    sent: [] as Sent[],
    asked: [] as string[],
    down: false,
    /** The next write is refused with this. */
    no: undefined as ApiError | undefined,
    /** What a write changes. */
    after: (_: Sent): unknown => undefined,
  };
  const read = (path: string): unknown => {
    const [name = "", query = ""] = path.split("?", 2);
    if (name === "/tickets") return [...server.tickets];
    if (name === "/ticket-progress") return server.progress;
    if (name.endsWith("/checks")) return server.checks;
    if (name.endsWith("/conflict")) return server.conflict;
    if (name.endsWith("/changes")) return server.changes;
    if (name.endsWith("/changes/file")) {
      return server.file(new URLSearchParams(query));
    }
    if (name === "/tasks") return server.tasks;
    if (name.endsWith("/agreements")) return server.agreements;
    if (name.endsWith("/briefings")) return server.briefings;
    if (name.endsWith("/first-work")) return server.firstWork ?? [];
    if (name.endsWith("/merge-queue")) return { entries: server.queue };
    if (name.endsWith("/history")) return server.history;
    if (name.endsWith("/go-live")) return { steps: server.live };
    if (/^\/releases\/.*\/note$/.test(name)) return server.note;
    if (name === "/inbox") return { cards: server.cards, news: [] };
    if (name === "/releases") return server.releases;
    if (name === "/ideas") return server.ideas;
    if (name === "/people") return people;
    if (name === "/apps") {
      return [
        {
          id: "a1",
          name: "Green Apples",
          key: "GA",
          strategy: "mvp",
          repositories: [{ id: "repo1", name: "orchard" }],
        },
      ];
    }
    if (name === "/runs") {
      return { runs: server.runs, working: 0, apps: [], lastHour: {} };
    }
    if (name.endsWith("/conversation")) return { entries: server.entries };
    if (name === "/documents") {
      return query.includes("itemKind=idea")
        ? server.ideaDocuments
        : server.documents;
    }
    if (name.startsWith("/documents/")) {
      const id = name.split("/")[2];
      const all = [...server.documents, ...server.ideaDocuments];
      return { ...all.find((d) => d.id === id), content: `Text of ${id}` };
    }
    return [];
  };
  const api = {
    blob: async (path: string) => {
      server.asked.push(path);
      return server.picture;
    },
    request: async (
      path: string,
      { method = "GET", body }: Partial<Sent> = {},
    ) => {
      if (method !== "GET") {
        // Without a connection nothing arrives.
        if (connection === "offline") throw new TypeError("offline");
        const sent = { path, method, body };
        server.sent.push(sent);
        const no = server.no;
        server.no = undefined;
        if (no) throw no;
        return server.after(sent) ?? {};
      }
      server.asked.push(path);
      if (server.down) {
        throw new ApiError("internal", "The server does not answer.");
      }
      return read(path);
    },
  } as unknown as Api;
  const outbox = new Outbox(api, "p1", () => {});
  outbox.start();
  const session: Session = {
    api,
    connection:
      connection === "online"
        ? { state: connection }
        : connectionOf({ online: false, server: false, alone: false }),
    outbox,
    listen: (hear) => {
      hearing.add(hear);
      return () => hearing.delete(hear);
    },
    last: new Map(),
  };
  /** The server says that something of this kind has changed. */
  const changed = (object: Event["object"]) => {
    for (const hear of hearing) hear({ object } as Event);
  };
  return { server, session, changed };
}
