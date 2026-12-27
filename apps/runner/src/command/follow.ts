// Follows an item and says in words what happens, until a person is needed or
// it is over.
import type {
  CostEstimate,
  CostSum,
  Costs,
  Decision,
  DocumentRef,
  RepositoryCommit,
  StageRun,
  Ticket,
} from "@asmodeus/contracts";
import type { Engine } from "./engine.ts";

export interface Item {
  kind: "idea" | "ticket";
  id: string;
}

const stages: Record<string, string> = {
  discovery: "Discovery",
  prd: "Requirements",
  map: "Screen map",
  screens: "Screens",
  slicing: "Split into tickets",
  plan: "Ticket plan",
  tests: "Tests before the build",
  build: "Build",
  review: "Review",
  testing: "In test",
  release: "Merge",
};
const states: Record<string, string> = {
  waiting: "waits",
  running: "works",
  checking: "is checked",
  deciding: "waits for a person",
  done: "done",
};

export const overIn = (t: Ticket) =>
  ["ready_to_release", "released", "cancelled"].includes(t.state);

/** Little is never shown as nothing. */
const dollars = (n: number) =>
  n < 0.01 ? "less than $0.01" : `$${n.toFixed(2)}`;

/** What an item will probably cost, and what is not known about that. */
export function estimateText({ range, noPrice }: CostEstimate): string {
  if (!range.high) return "Nothing more has to be paid for.";
  const amount = `It will probably cost ${dollars(range.low)} to ${dollars(range.high)}, counted by list prices.`;
  if (!noPrice?.length) return amount;
  return `Price not known for ${noPrice.join(", ")}, so it is counted as work of the small size. ${amount} The tokens are counted too.`;
}

const thousands = (n: number) => `${Math.round(n / 1000)}k`;

/** An amount that is not known is never shown as nothing. */
export function costText(sum: CostSum): string {
  if (!sum.lines) return "nothing used yet";
  const usd = dollars(sum.usd);
  const amount =
    sum.notKnown === 0
      ? usd
      : sum.notKnown === sum.lines
        ? "price not known"
        : `${usd}, and more whose price is not known`;
  return `${amount} (${thousands(sum.input + sum.cacheWrite)} tokens in, ${thousands(sum.cacheRead)} from the cache, ${thousands(sum.output)} out)`;
}

/** The tickets that belong to an item: itself, or those of an idea. */
export async function ticketsOf(engine: Pick<Engine, "ask">, item: Item) {
  const all = await engine.ask<Ticket[]>("/tickets");
  return all.filter((t) =>
    item.kind === "ticket" ? t.id === item.id : t.ideaId === item.id,
  );
}

/** The cards of an item that wait for an answer. */
export async function cardsOf(engine: Pick<Engine, "ask">, item: Item) {
  const items = new Map([[item.id, item.kind as string]]);
  for (const t of await ticketsOf(engine, item)) items.set(t.id, "ticket");
  const all = await Promise.all(
    [...items].map(([id, kind]) =>
      engine.ask<Decision[]>(
        `/decisions?itemKind=${kind}&itemId=${encodeURIComponent(id)}`,
      ),
    ),
  );
  return all.flat().filter((d) => d.state === "waiting");
}

export async function costOf(engine: Pick<Engine, "ask">, item: Item) {
  const costs = await engine.ask<Costs>(
    `/costs?${item.kind}Id=${encodeURIComponent(item.id)}&by=model`,
  );
  return costs;
}

export async function follow(
  engine: Pick<Engine, "ask" | "working">,
  item: Item,
  say: (text: string) => void,
  options: { signal: AbortSignal; every?: number },
): Promise<"over" | "person"> {
  const seen = new Set<string>();
  let quiet = 0;
  while (!options.signal.aborted) {
    const tickets = await ticketsOf(engine, item);
    const names = new Map(tickets.map((t) => [t.id, `${t.number} ${t.title}`]));
    const items = [item, ...tickets.map((t) => ({ kind: "ticket", id: t.id }))];
    for (const one of items.filter(
      (x, i) => items.findIndex((y) => y.id === x.id) === i,
    )) {
      const runs = await engine.ask<StageRun[]>(
        `/stage-runs?itemKind=${one.kind}&itemId=${encodeURIComponent(one.id)}`,
      );
      for (const r of runs) {
        const key = `${r.id} ${r.state} ${r.sentBack}`;
        if (seen.has(key) || r.state === "skipped") continue;
        seen.add(key);
        const state = r.sentBack
          ? `sent back${r.reason ? `: ${r.reason}` : ""}`
          : states[r.state];
        const again = r.attempt > 1 ? `, try ${r.attempt}` : "";
        const name = names.get(one.id) ?? "The wish";
        say(`${name}: ${stages[r.stage] ?? r.stage}${again}, ${state}`);
      }
    }
    if (tickets.length && tickets.every(overIn)) return "over";
    // Work that runs beside a card is finished first.
    const waits = (await cardsOf(engine, item)).length > 0;
    quiet = waits && engine.working() === 0 ? quiet + 1 : 0;
    if (quiet > 1) return "person";
    await new Promise((done) => setTimeout(done, options.every ?? 2000));
  }
  return "person";
}

/** What a person has seen: a yes counts only for exactly this. */
export interface Seen {
  decisionId: string;
  versions: DocumentRef[];
  commits: RepositoryCommit[];
}

export const seenIn = (card: Decision): Seen => ({
  decisionId: card.id,
  versions: card.versions,
  commits: card.commits,
});

/** Whether a card still asks about exactly what the person has seen. */
export const sameAs = (card: Decision, seen: Seen | undefined) =>
  JSON.stringify(seenIn(card)) === JSON.stringify(seen);
