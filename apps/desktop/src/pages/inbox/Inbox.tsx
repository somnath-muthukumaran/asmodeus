import type { Inbox as Answer, PersonShort } from "@asmodeus/contracts";
import { EntryCards, type MenuItem, PageState } from "@asmodeus/ui";
import { useEffect, useRef, useState } from "react";
import { type Prefs, usePrefs } from "../../app/prefs.ts";
import { roleNames } from "../../app/words.ts";
import { useLoaded, useSession } from "../../lib/session.ts";
import { useApps } from "../../parts/apps.ts";
import { useParts } from "../../parts/context.ts";
import { ListHead } from "../../parts/ListHead.tsx";
import { ListState } from "../../parts/ListState.tsx";
import { useScope } from "../../parts/scope.ts";
import { useTechnical } from "../../parts/technical.tsx";
import { ViewOptions } from "../../parts/ViewOptions.tsx";
import { type Filter, useView } from "../../parts/view.ts";
import { ToHome } from "../home/first-day/Empty.tsx";
import { appIdOf, cardOf, type Shown } from "./cards.ts";
import styles from "./Inbox.module.css";
import { Pane, rowId } from "./Pane.tsx";
import { useRerender } from "./rerender.ts";
import {
  groupNames,
  groupOf,
  groupsOf,
  inboxKinds,
  kindOf,
  kinds,
  nextEffect,
  type Order,
  type Row,
  rowsOf,
  waitsFor,
} from "./rows.ts";
import { decisionName } from "./words.ts";

const desktopChoices: [NonNullable<Prefs["desktop"]>, string][] = [
  ["all", "All"],
  ["decisions", "Decisions"],
  ["none", "None"],
];

const orders = [
  { value: "waiting", label: "Longest wait first" },
  { value: "new", label: "Newest first" },
];

const found = (row: Row, search: string) => {
  const words = [row.item.title, row.item.number];
  if (row.type === "decision") {
    const { question, reason } = row.card.decision;
    words.push(question, reason, decisionName(row));
  }
  return words.join(" ").toLowerCase().includes(search.trim().toLowerCase());
};

export function Inbox() {
  const { me, address, go } = useParts();
  const { connection } = useSession();
  const inbox = useLoaded<Answer>("/inbox", [...inboxKinds]);
  const people =
    useLoaded<PersonShort[]>("/people", ["person"]).data ?? ([] as const);
  const { app, apps, appOf } = useApps();
  const [technical] = useTechnical();
  const [scope, setScope] = useScope("mine");
  const [prefs, save] = usePrefs(me.person.id);
  const [clicked, setClicked] = useState<string>();
  const list = useRef<HTMLDivElement>(null);

  const now = Date.now();
  const rows = rowsOf(inbox.data, now);
  useRerender(nextEffect(rows));

  const id = me.person.id;
  const who = { me: id, alone: me.alone, people: [...people] };
  const shown: Shown = { ...who, appOf, technical, now };
  const viewer = { me: id, team: scope === "team" };
  const scoped = rows.filter((row) => groupOf(row, viewer));

  const query = new URLSearchParams(address.split("?", 2)[1] ?? "");
  // The sidebar chooses the app, and View can widen the list again.
  const one = query.getAll("f.show").includes("all") ? undefined : app;
  const inApp = (row: Row) => !one || appIdOf(row) === one.id;
  const here = scoped.filter(inApp);

  const waiting = [
    ...new Set(
      rows.flatMap((row) =>
        row.type === "decision" && row.open ? row.card.waitsForIds : [],
      ),
    ),
  ].flatMap((value) => {
    const label =
      value === id ? "You" : who.people.find((p) => p.id === value)?.name;
    return label ? [{ value, label }] : [];
  });

  const filters: Filter<Row>[] = [
    ...(app
      ? [
          {
            key: "show",
            label: "Show",
            options: [{ value: "all", label: "All your apps" }],
            match: () => true,
          },
        ]
      : []),
    ...(!one && apps.length > 1
      ? [
          {
            key: "app",
            label: "App",
            options: apps.map((a) => ({ value: a.id, label: a.name })),
            match: (row: Row, value: string) => appIdOf(row) === value,
          },
        ]
      : []),
    {
      key: "kind",
      label: "Kind",
      options: kinds,
      match: (row, value) => inApp(row) && kindOf(row) === value,
    },
    ...(me.alone
      ? []
      : [
          {
            key: "waits",
            label: "Waits for",
            options: waiting,
            match: (row: Row, value: string) =>
              inApp(row) && waitsFor(row, value),
          },
        ]),
  ];
  const view = useView<Row>({ orders, filters });

  const searched = scoped.filter((row) => found(row, view.search));
  const left = searched.filter((row) => inApp(row) && view.passes(row));
  const groups = groupsOf(left, viewer, view.order as Order);
  const agents = left.reduce(
    (sum, row) =>
      sum +
      (row.type === "news" && row.news.kind === "working"
        ? (row.news.agents ?? 1)
        : 0),
    0,
  );
  const cards = groups.map((group) => ({
    id: group.id,
    ...groupNames[group.id],
    ...(group.id === "updates" &&
      agents > 1 && { note: `${agents} agents working` }),
    cards: group.entries.map((entry) => cardOf(entry, shown)),
  }));
  const entries = groups.flatMap((group) => group.entries);

  const selected = query.get("item");
  const open = rows.filter((row) => row.item.id === selected);
  const [first, ...more] = open;
  const current =
    entries.find((e) => e.id === clicked && e.item.id === selected) ??
    entries.find((e) => e.item.id === selected);

  const choose = (item: string | undefined) => {
    const next = new URLSearchParams(location.search);
    if (item) next.set("item", item);
    else next.delete("item");
    const text = next.toString();
    // Back leaves the Inbox, and does not step through what was read in it.
    go(`${location.pathname}${text && `?${text}`}`, true);
  };
  const close = () => {
    list.current?.querySelector<HTMLElement>('[aria-current="true"]')?.focus();
    choose(undefined);
  };
  const closing = useRef(close);
  closing.current = close;
  const reading = !!first;
  useEffect(() => {
    if (!reading) return;
    const pressed = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      if ((event.target as Element).closest?.("input, textarea")) return;
      event.preventDefault();
      closing.current();
    };
    addEventListener("keydown", pressed);
    return () => removeEventListener("keydown", pressed);
  }, [reading]);

  const needs = here.filter((row) => waitsFor(row, id)).length;
  const count = `${
    needs === 0
      ? "Nothing needs you"
      : `${needs} ${needs === 1 ? "needs" : "need"} you`
  }${one ? " here" : ""}`;
  const others = scoped.length - here.length;
  const text = one
    ? `Only ${one.name}.${others ? ` ${others} more in your other apps.` : ""}`
    : "From all your apps. Decide here, or open the work.";

  const roles = me.person.roles.map((role) => roleNames[role]);
  const empty = {
    title: "Nothing needs you right now",
    text: me.alone
      ? "Decisions arrive here when an agent needs you."
      : `Decisions for the ${roles.length === 1 ? "role" : "roles"} ${roles.join(" and ")} arrive here. Team shows what waits for others.`,
    action: <ToHome />,
  };
  // Only what is done is left.
  const quiet =
    !view.search &&
    !view.set &&
    here.length > 0 &&
    groups.every((group) => group.id === "done");

  const desktop: MenuItem[] = desktopChoices.map(([value, label]) => {
    const chosen = (prefs.desktop ?? "decisions") === value;
    return {
      label: `Desktop notifications: ${label}`,
      ...(chosen && { icon: "approve" as const, note: "Chosen now" }),
      onSelect: () => save({ desktop: value }),
    };
  });

  return (
    <div className={styles.page}>
      <ListHead
        title="Inbox"
        {...(inbox.data && { count })}
        text={text}
        search={{
          label: "Search inbox",
          value: view.search,
          onValueChange: view.setSearch,
        }}
        view={<ViewOptions view={view} items={searched} />}
        scope={{ value: scope, onChange: setScope }}
        more={desktop}
      />
      <div className={styles.body}>
        <div
          ref={list}
          className={`${styles.list} ${reading ? styles.narrow : ""}`}
        >
          <ListState
            loading={inbox.loading}
            error={
              inbox.error ??
              (inbox.old ? "The newest did not come." : undefined)
            }
            onRetry={inbox.reload}
            total={inbox.data && here.length}
            shown={left.length}
            empty={empty}
            search={view.search}
            onClear={view.clear}
            offline={connection.state !== "online"}
          >
            {quiet && <PageState kind="empty" {...empty} />}
            <div className={styles.cards}>
              <EntryCards
                label="Inbox"
                groups={cards}
                current={current?.id}
                onOpen={(entry) => {
                  setClicked(entry);
                  choose(entries.find((e) => e.id === entry)?.item.id);
                }}
              />
            </div>
          </ListState>
        </div>
        {first && (
          <Pane
            key={`${selected} ${clicked}`}
            rows={[first, ...more]}
            chosen={(current?.rows ?? []).map(rowId)}
            who={who}
            technical={technical}
            now={now}
            onClose={close}
          />
        )}
      </div>
    </div>
  );
}
