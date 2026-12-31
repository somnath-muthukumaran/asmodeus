// Everything that Jump to finds, made from the lists that the server gives this
// person. What they may not see is in none of them.
import {
  type AppShort,
  agentDefaults,
  type Chat,
  type Designs,
  type Idea,
  type InboxCard,
  type KnowledgeTree,
  type Me,
  may,
  type PersonShort,
  type Release,
  type RunRow,
  states,
  type Ticket,
} from "@asmodeus/contracts";
import type { FlagProps, IconName } from "@asmodeus/ui";
import { stateWords as designStates } from "../../pages/designs/rows.ts";
import * as ideaWords from "../../pages/ideas/words.ts";
import { placeOf } from "../../pages/knowledge/words.ts";
import { agentName } from "../../pages/tickets/ticket/words.ts";
import * as ticketWords from "../../pages/tickets/words.ts";
import { pages, sees } from "../pages.ts";
import { roleNames } from "../words.ts";

export const kinds = {
  idea: { name: "Ideas", icon: "shaping" },
  ticket: { name: "Tickets", icon: "tickets" },
  release: { name: "Releases", icon: "release" },
  page: { name: "Pages", icon: "knowledge" },
  design: { name: "Designs", icon: "designs" },
  chat: { name: "Chats", icon: "chat" },
  person: { name: "People", icon: "person" },
  agent: { name: "Agents", icon: "arsenal" },
} as const satisfies Record<string, { name: string; icon: IconName }>;

export type Kind = keyof typeof kinds;
export const allKinds = Object.keys(kinds) as Kind[];

export type Entry = {
  key: string;
  kind: Kind;
  title: string;
  /** Its number, or where it stands. */
  note: string;
  /** Undefined for what belongs to no app. */
  appId?: string | undefined;
  to: string;
  state?: Pick<FlagProps, "tone" | "word"> | undefined;
  needs?: boolean;
  /** What the search looks through, in small letters. */
  words: string;
  /** The number without its dash, such as pay131. */
  flat: string;
};

export type Lists = {
  apps?: AppShort[] | undefined;
  ideas?: Idea[] | undefined;
  tickets?: Ticket[] | undefined;
  releases?: Release[] | undefined;
  designs?: Designs | undefined;
  chats?: Chat[] | undefined;
  people?: PersonShort[] | undefined;
  runs?: RunRow[] | undefined;
  cards?: InboxCard[] | undefined;
  /** Of the app that is open. */
  knowledge?: { appId: string; tree: KnowledgeTree } | undefined;
};

const flatten = (text: string) => text.toLowerCase().replace(/[\s-]/g, "");

const waits: Entry["state"] = { tone: "you", word: "Needs you" };

export function entriesOf(lists: Lists, me: Me): Entry[] {
  const mine = new Set(
    (lists.cards ?? [])
      .filter(
        ({ decision, waitsForIds }) =>
          waitsForIds.includes(me.person.id) &&
          ["waiting", "signed_by_one"].includes(decision.state),
      )
      .map(({ decision }) => decision.itemId),
  );
  const out: Entry[] = [];
  const add = (entry: Omit<Entry, "words" | "flat">, number = "") =>
    out.push({
      ...entry,
      state: entry.needs ? waits : entry.state,
      words: `${number} ${entry.title}`.toLowerCase(),
      flat: flatten(number),
    });

  for (const idea of lists.ideas ?? []) {
    add(
      {
        key: `idea:${idea.number}`,
        kind: "idea",
        title: idea.title,
        note: idea.number,
        appId: idea.appId,
        to: `/ideas/${idea.number}`,
        state: {
          tone: ideaWords.toneOf(idea.state),
          word: ideaWords.stateName(idea.state),
        },
        needs: mine.has(idea.id),
      },
      idea.number,
    );
  }
  for (const ticket of lists.tickets ?? []) {
    add(
      {
        key: `ticket:${ticket.number}`,
        kind: "ticket",
        title: ticket.title,
        note: ticket.number,
        appId: ticket.appId,
        to: `/tickets/${ticket.number}`,
        state: {
          tone: ticketWords.toneOf(ticket.state),
          word: ticketWords.stateName(ticket.state),
        },
        needs: mine.has(ticket.id),
      },
      ticket.number,
    );
  }
  for (const release of lists.releases ?? []) {
    add(
      {
        key: `release:${release.number}`,
        kind: "release",
        title: release.name,
        note: release.number,
        appId: release.appId,
        to: `/releases/${release.number}`,
        state: {
          tone: release.state === "ready_to_release" ? "good" : "neutral",
          word: states.release.states[release.state]?.name ?? release.state,
        },
        needs: mine.has(release.id),
      },
      release.number,
    );
  }
  for (const page of pages) {
    // A page that needs to know what it is about cannot be opened by itself.
    if (!page.icon && !page.settings && !page.part && page.path !== "/help")
      continue;
    if (!sees(me, page)) continue;
    add({
      key: `page:${page.path}`,
      kind: "page",
      title: page.title,
      note: page.settings ? `Settings › ${page.settings}` : (page.note ?? ""),
      to: page.path,
    });
  }
  const known = lists.knowledge;
  for (const { id, title, kind, folder } of known?.tree.pages ?? []) {
    // The documents of an idea are found with the idea.
    if (kind === "document") continue;
    add({
      key: `known:${id}`,
      kind: "page",
      title,
      note: `Knowledge › ${placeOf(known?.tree.folders ?? [], folder)}`,
      appId: known?.appId,
      to: `/knowledge?${new URLSearchParams({ page: id })}`,
    });
  }
  for (const screen of lists.designs?.screens ?? []) {
    const { tone, word } = designStates[screen.state];
    add({
      key: `design:${screen.id}`,
      kind: "design",
      title: screen.name,
      note: screen.flow,
      appId: screen.appId,
      to: `/designs/workspace?file=${encodeURIComponent(screen.id)}`,
      state: { tone: tone === "quiet" ? "neutral" : tone, word },
    });
  }
  for (const chat of lists.chats ?? []) {
    if (chat.hidden || chat.removed) continue;
    add({
      key: `chat:${chat.id}`,
      kind: "chat",
      title: chat.title,
      note: chat.last,
      appId: chat.appId,
      to: `/?chat=${encodeURIComponent(chat.id)}`,
    });
  }
  // A person is found with the tickets that they own.
  if (!me.alone && may(me, "tickets", "view")) {
    for (const person of lists.people ?? []) {
      if (person.status !== "active") continue;
      const roles = person.roles.map((role) => roleNames[role]).join(", ");
      add({
        key: `person:${person.id}`,
        kind: "person",
        title: person.name,
        note: [roles, "tickets they own"].filter(Boolean).join(" · "),
        to: `/tickets?${new URLSearchParams({ group: "owner", q: person.name })}`,
      });
    }
  }
  const arsenal = pages.find((page) => page.path === "/arsenal");
  if (arsenal && sees(me, arsenal)) {
    const busy = new Map<string, number>();
    for (const { state, stage } of lists.runs ?? []) {
      if (state !== "working") continue;
      const name = agentName(stage);
      busy.set(name, (busy.get(name) ?? 0) + 1);
    }
    for (const { key, name, does } of agentDefaults.agents) {
      const n = busy.get(name);
      add({
        key: `agent:${key}`,
        kind: "agent",
        title: name,
        note: does,
        to: "/arsenal",
        ...(lists.runs && {
          state: n
            ? { tone: "good", word: `Working · ${n}` }
            : { tone: "neutral", word: "Idle" },
        }),
      });
    }
  }
  return out;
}

/**
 * What fits, the best first. A whole number such as "pay131" is found in every
 * app. `appId` is the app to look in, and `here` the one that is open.
 */
export function found(
  entries: Entry[],
  search: string,
  { appId, here }: { appId?: string | undefined; here?: string | undefined },
): Entry[] {
  const words = search.trim().toLowerCase();
  if (!words) return [];
  const flat = flatten(words);
  const number = flat.length > 3 && /\d/.test(flat);
  const hits: { entry: Entry; rank: number }[] = [];
  for (const entry of entries) {
    const exact = number && entry.flat === flat;
    const inside = !appId || !entry.appId || entry.appId === appId;
    if (!exact && !inside) continue;
    const at = entry.words.indexOf(words);
    if (at < 0 && !exact && !(number && entry.flat.startsWith(flat))) continue;
    const title = entry.title.toLowerCase();
    const best = exact
      ? 0
      : at < 0 || title.startsWith(words) || entry.words.startsWith(words)
        ? 1
        : entry.words[at - 1] === " "
          ? 2
          : 3;
    hits.push({ entry, rank: best * 2 + (entry.appId === here ? 0 : 1) });
  }
  return hits.sort((a, b) => a.rank - b.rank).map(({ entry }) => entry);
}
