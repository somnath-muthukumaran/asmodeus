// A made-up server for the decision card.
import type {
  Event,
  PersonShort,
  Role,
  TicketChanges,
  TicketChecks,
} from "@asmodeus/contracts";
import { type Api, ApiError } from "../../app/api.ts";
import type { Connection } from "../../lib/connection.ts";
import type { Outbox } from "../../lib/outbox.ts";
import type { Session } from "../../lib/session.ts";

export const team: PersonShort[] = (
  [
    ["p1", "Robin", ["developer"]],
    ["p2", "Kim", ["qa"]],
    ["p3", "Noa", ["product"]],
    ["p4", "Ari", ["lead"]],
    ["p5", "Uli", ["developer"]],
    ["p6", "Sam", ["owner"]],
  ] as [string, string, Role[]][]
).map(([id, name, roles]) => ({ id, name, roles, status: "active" }));

export const noChanges = (): TicketChanges => ({
  state: "ready",
  findings: [],
  jobs: [],
  protected: [],
  comments: [],
  ruleChanges: [],
  newPackages: [],
  notChecked: [],
  mayRemark: false,
  mayChangeRules: false,
});

export const noChecks = (): TicketChecks => ({
  checks: [],
  commits: [],
  running: false,
  mayRunAgain: false,
  mayCheckByHand: false,
  byHandRoles: [],
});

export function server(connection: Connection["state"] = "online") {
  const world = {
    /** By path, with the query first and then without. */
    answers: { "/people": team } as Record<string, unknown>,
    /** Paths that fail. */
    broken: new Set<string>(),
    sent: [] as { path: string; body: Record<string, unknown> }[],
    asked: [] as string[],
    /** What a command answers. Set to hold it or to say no. */
    reply: async (): Promise<unknown> => ({ effect: "done" }),
  };
  const session: Session = {
    api: {
      request: async (path: string) => {
        world.asked.push(path);
        const short = path.split("?", 1)[0] as string;
        if (world.broken.has(short)) {
          throw new ApiError("internal", "The server does not answer.");
        }
        const found = world.answers[path] ?? world.answers[short];
        if (found !== undefined) return found;
        if (short.endsWith("/changes")) return noChanges();
        if (short.endsWith("/steps")) return { steps: [], more: false };
        if (short.endsWith("/checks")) return noChecks();
        return [];
      },
    } as unknown as Api,
    connection: { state: connection },
    outbox: {
      command: (path: string, body: Record<string, unknown>) => {
        world.sent.push({ path, body });
        return world.reply();
      },
    } as unknown as Outbox,
    listen: (_hear: (event?: Event) => void) => () => {},
    last: new Map(),
  };
  return { world, session };
}
