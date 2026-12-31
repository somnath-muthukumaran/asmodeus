// Jump to: finds anything the person may open, from every page.
import type {
  Chat,
  Designs,
  Idea,
  Inbox,
  KnowledgeTree,
  PersonShort,
  Release,
  RunList,
  Ticket,
} from "@asmodeus/contracts";
import { may } from "@asmodeus/contracts";
import {
  JumpBox,
  type JumpRow,
  type JumpSection,
  SidebarButton,
} from "@asmodeus/ui";
import { useDeferredValue, useLayoutEffect, useMemo, useState } from "react";
import { useLoaded } from "../../lib/session.ts";
import { useApps } from "../../parts/apps.ts";
import { useParts } from "../../parts/context.ts";
import { useScope } from "../../parts/scope.ts";
import { when } from "../../parts/time.tsx";
import { pageAt, sees } from "../pages.ts";
import {
  allKinds,
  type Entry,
  entriesOf,
  found,
  type Kind,
  kinds,
} from "./entries.ts";
import { recentOf } from "./recent.ts";

const mac = /Mac/.test(navigator.platform);
/** Rows of one kind among all, and of one kind alone. */
const few = 4;
const many = 50;

export function JumpButton({
  collapsed,
  onClick,
}: {
  collapsed: boolean;
  onClick: () => void;
}) {
  return (
    <SidebarButton
      icon="search"
      label="Jump to ticket, page…"
      keys={mac ? "⌘K" : "Ctrl K"}
      keyshortcuts={mac ? "Meta+K" : "Control+K"}
      quiet
      collapsed={collapsed}
      onClick={onClick}
    />
  );
}

/** The box, and the keys that open it on every page. */
export function Jump({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  // Before the page is drawn, so that the key works as soon as it is seen.
  useLayoutEffect(() => {
    const pressed = (event: KeyboardEvent) => {
      const main = mac ? event.metaKey : event.ctrlKey;
      const other = mac ? event.ctrlKey : event.metaKey;
      if (event.key.toLowerCase() !== "k" || !main || other) return;
      if (event.altKey || event.shiftKey || event.defaultPrevented) return;
      const above = '[role="dialog"], [role="alertdialog"], [role="menu"]';
      if (!open && document.querySelector(above)) return;
      event.preventDefault();
      if (!event.repeat) onOpenChange(!open);
    };
    addEventListener("keydown", pressed);
    return () => removeEventListener("keydown", pressed);
  }, [open, onOpenChange]);
  // The lists are only asked for while it is open.
  return open ? <Box close={() => onOpenChange(false)} /> : null;
}

function Box({ close }: { close: () => void }) {
  const { me, go, done } = useParts();
  const { apps, app, appOf, open: openApp } = useApps();
  const [, setScope] = useScope();
  const ideas = useLoaded<Idea[]>("/ideas", ["idea"]);
  const tickets = useLoaded<Ticket[]>("/tickets", ["ticket"]);
  const releases = useLoaded<Release[]>("/releases", ["release"]);
  const designs = useLoaded<Designs>("/designs", ["screen", "stage_run"]);
  const chats = useLoaded<Chat[]>("/chats", ["chat", "message"]);
  const people = useLoaded<PersonShort[]>("/people", ["person"]);
  const runs = useLoaded<RunList>("/runs", ["job"]);
  const inbox = useLoaded<Inbox>("/inbox", ["decision"]);
  const read = app ?? (apps.length === 1 ? apps[0] : undefined);
  const known = useLoaded<KnowledgeTree>(
    read && may(me, "knowledge", "view")
      ? `/apps/${read.id}/knowledge`
      : undefined,
    ["page", "knowledge_folder"],
  );

  const [search, setSearch] = useState("");
  const [kind, setKind] = useState<Kind | "all">("all");
  const [everywhere, setEverywhere] = useState(false);
  const [active, setActive] = useState(0);
  const words = useDeferredValue(search).trim();
  const inApp = everywhere ? undefined : app;

  const entries = useMemo(
    () =>
      entriesOf(
        {
          ideas: ideas.data,
          tickets: tickets.data,
          releases: releases.data,
          designs: designs.data,
          chats: chats.data,
          people: people.data,
          runs: runs.data?.runs,
          cards: inbox.data?.cards,
          knowledge: read && known.data && { appId: read.id, tree: known.data },
        },
        me,
      ),
    [
      ideas.data,
      tickets.data,
      releases.data,
      designs.data,
      chats.data,
      people.data,
      runs.data,
      known.data,
      read,
      inbox.data,
      me,
    ],
  );
  const hits = useMemo(
    () => found(entries, words, { appId: inApp?.id, here: app?.id }),
    [entries, words, inApp?.id, app?.id],
  );

  const change = <T,>(set: (value: T) => void) => {
    return (value: T) => {
      set(value);
      setActive(0);
    };
  };
  const now = new Date();
  const rowOf = (entry: Entry, at?: string): JumpRow => ({
    id: entry.key,
    icon: kinds[entry.kind].icon,
    title: entry.title,
    note: entry.note,
    state: entry.state,
    ...(entry.appId !== app?.id && { place: appOf(entry.appId)?.name }),
    ...(at && { when: when(new Date(at), now) }),
    onOpen: () => {
      // The tickets of somebody else do not show under Mine.
      if (entry.kind === "person") setScope("team");
      go(entry.to);
    },
  });
  const create: JumpRow[] = [
    visible("/ideas") && {
      id: "new-idea",
      icon: "plus" as const,
      title: "New idea",
      note: "Opens a form in Ideas",
      onOpen: () => go("/ideas?new"),
    },
    visible("/tickets") && {
      id: "new-ticket",
      icon: "plus" as const,
      title: "New ticket",
      note: "Opens a form in Tickets",
      onOpen: () => go("/tickets?new"),
    },
  ].filter((row) => !!row);
  function visible(path: string) {
    const page = pageAt(path)?.page;
    return !!page && sees(me, page);
  }

  const ofKind = (entry: Entry) => kind === "all" || entry.kind === kind;
  const sections: JumpSection[] = [];
  const add = (name: string, rows: JumpRow[]) => {
    if (rows.length) sections.push({ name, rows });
  };
  if (!words) {
    const here = entries.filter(
      (one) => ofKind(one) && (!inApp || !one.appId || one.appId === inApp.id),
    );
    const needs = here.filter((one) => one.needs).slice(0, few);
    add(
      "Needs you",
      needs.map((one) => rowOf(one)),
    );
    const byKey = new Map(here.map((one) => [one.key, one]));
    add(
      "Recent",
      recentOf(me.person.id)
        .flatMap(({ key, at }) => {
          const one = byKey.get(key);
          return one && !needs.includes(one) ? [rowOf(one, at)] : [];
        })
        .slice(0, 6),
    );
    if (kind === "all") add("Create", create);
  } else if (kind === "all") {
    const [top] = hits;
    if (top) add("Top result", [rowOf(top)]);
    for (const one of allKinds) {
      const all = hits.filter((hit) => hit.kind === one);
      const rows = all.filter((hit) => hit !== top).slice(0, few);
      if (!rows.length) continue;
      add(kinds[one].name, [
        ...rows.map((hit) => rowOf(hit)),
        ...(all.length > few + 1
          ? [
              {
                id: `all-${one}`,
                icon: "search" as const,
                title: `Show all ${all.length}`,
                note: kinds[one].name,
                stays: true,
                onOpen: () => change(setKind)(one),
              },
            ]
          : []),
      ]);
    }
    const small = words.toLowerCase();
    add(
      "Switch app",
      apps
        .filter(
          (one) => one.id !== app?.id && one.name.toLowerCase().includes(small),
        )
        .slice(0, few)
        .map((one) => ({
          id: `app-${one.id}`,
          icon: "home" as const,
          title: `Switch to ${one.name}`,
          onOpen: () => {
            openApp(one.id);
            done(`Switched to ${one.name}.`);
            go("/");
          },
        })),
    );
    add(
      "Create",
      create.filter((row) => row.title.toLowerCase().includes(small)),
    );
  } else {
    add(
      kinds[kind].name,
      hits
        .filter(ofKind)
        .slice(0, many)
        .map((hit) => rowOf(hit)),
    );
  }

  const lists = [
    ["Ideas", ideas],
    ["Tickets", tickets],
    ["Releases", releases],
    ["Designs", designs],
    ["Chats", chats],
    ["People", people],
  ] as const;
  // What the person may not see is refused, and that is nothing to report.
  const wanted = lists.filter(([name]) => {
    const path = `/${name.toLowerCase()}`;
    return name === "Releases"
      ? may(me, "releases", "view")
      : name === "Chats" || name === "People" || visible(path);
  });
  const missing = wanted.filter(([, one]) => one.error).map(([name]) => name);
  const loading = wanted.some(([, one]) => one.loading);

  const none = !sections.length;
  if (none && words && !loading) {
    const instead: JumpRow[] = [
      ...(inApp
        ? [
            {
              id: "everywhere",
              icon: "search" as const,
              title: "Search all apps",
              stays: true,
              onOpen: () => change(setEverywhere)(true),
            },
          ]
        : []),
      ...create.slice(0, 1),
    ];
    add("Instead", instead);
  }
  const total = kind === "all" ? hits.length : hits.filter(ofKind).length;
  const more = kind !== "all" && total > many;
  const place = inApp?.name ?? "all apps";
  const foot = loading
    ? "Loading…"
    : !words
      ? inApp
        ? `Showing ${inApp.name} and shared`
        : "Showing all apps"
      : more
        ? `The first ${many} of ${total}. Type more to find the others.`
        : `${total} ${total === 1 ? "result" : "results"} in ${place}`;

  return (
    <JumpBox
      open
      onOpenChange={(next) => !next && close()}
      label="Search or jump to"
      value={search}
      onValueChange={change(setSearch)}
      scope={
        app && {
          word: inApp?.name ?? "All apps",
          hint: inApp ? "Search all apps" : `Search only in ${app.name}`,
          onClick: () => change(setEverywhere)(!everywhere),
        }
      }
      filters={[
        { value: "all", label: "All" },
        ...allKinds
          .filter((one) => {
            if (one === "idea") return visible("/ideas");
            if (one === "ticket") return visible("/tickets");
            if (one === "release") return may(me, "releases", "view");
            if (one === "design") return visible("/designs");
            if (one === "agent") return visible("/arsenal");
            if (one === "person") return !me.alone && visible("/tickets");
            return true;
          })
          .map((one) => ({
            value: one,
            label: kinds[one].name,
            ...(words && {
              count: hits.filter((hit) => hit.kind === one).length,
            }),
          })),
      ]}
      filter={kind}
      onFilterChange={(value) => change(setKind)(value as Kind | "all")}
      sections={sections}
      active={active}
      onActiveChange={setActive}
      message={
        missing.length ? (
          <p role="alert">{missing.join(", ")} could not be loaded.</p>
        ) : none && !loading ? (
          words ? (
            <>
              <strong>Nothing matches “{words}”</strong>
              <p>
                Searched {inApp?.name ?? "every app"}
                {kind !== "all" && ` · ${kinds[kind].name}`}.
              </p>
            </>
          ) : (
            <>
              <strong>Nothing here yet</strong>
              <p>Type to search, or pick another filter.</p>
            </>
          )
        ) : undefined
      }
      foot={foot}
    />
  );
}
