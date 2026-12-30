import {
  type Event,
  type Idea,
  type Inbox,
  may,
  type PersonShort,
  type Release,
  type Ticket,
  type TicketProgress,
} from "@asmodeus/contracts";
import { Button, Icon, ViewSwitch } from "@asmodeus/ui";
import { type ReactNode, useEffect, useMemo, useRef } from "react";
import { pages, sees } from "../../app/pages.ts";
import { useLoaded, useSession } from "../../lib/session.ts";
import { useApps } from "../../parts/apps.ts";
import { useParts } from "../../parts/context.ts";
import { ListHead } from "../../parts/ListHead.tsx";
import { ListState } from "../../parts/ListState.tsx";
import { mine, useScope } from "../../parts/scope.ts";
import { useTechnical } from "../../parts/technical.tsx";
import { ViewOptions } from "../../parts/ViewOptions.tsx";
import { type Filter, useView } from "../../parts/view.ts";
import { Cards } from "./Cards.tsx";
import { List } from "./List.tsx";
import { NewTicket } from "./new/NewTicket.tsx";
import { type Grouping, groupsOf, type Item, itemsOf, sorted } from "./rows.ts";
import styles from "./Tickets.module.css";
import {
  columns,
  count,
  kindNames,
  needYou,
  partName,
  stateName,
} from "./words.ts";

type Loaded<T> = ReturnType<typeof useLoaded<T>> | undefined;

/** Asks only when `when` holds: what a person may not see is not asked for. */
function Asked<T>(props: {
  when: boolean;
  path: string;
  kinds: Event["object"][];
  children: (loaded: Loaded<T>) => ReactNode;
}) {
  return props.when ? <Ask {...props} /> : props.children(undefined);
}

function Ask<T>({
  path,
  kinds,
  children,
}: {
  path: string;
  kinds: Event["object"][];
  children: (loaded: Loaded<T>) => ReactNode;
}) {
  return children(useLoaded<T>(path, kinds));
}

export function Tickets() {
  const { me } = useParts();
  const seen = (path: string) => {
    const page = pages.find((p) => p.path === path);
    return !!page && sees(me, page);
  };
  return (
    <Asked<Release[]>
      when={seen("/releases")}
      path="/releases"
      kinds={["release", "ticket"]}
    >
      {(releases) => (
        <Asked<Idea[]> when={seen("/ideas")} path="/ideas" kinds={["idea"]}>
          {(ideas) => <Page releases={releases} ideas={ideas} />}
        </Asked>
      )}
    </Asked>
  );
}

const none: never[] = [];

function Page({
  releases,
  ideas,
}: {
  releases: Loaded<Release[]>;
  ideas: Loaded<Idea[]>;
}) {
  const { me, address, go } = useParts();
  const { connection } = useSession();
  const tickets = useLoaded<Ticket[]>("/tickets", [
    "ticket",
    "decision",
    "job",
    "cost_line",
  ]);
  const progress = useLoaded<TicketProgress[]>("/ticket-progress", [
    "ticket",
    "task",
    "stage_run",
    "job",
  ]);
  const inbox = useLoaded<Inbox>("/inbox", ["decision", "ticket"]);
  const people = useLoaded<PersonShort[]>("/people", ["person"]);
  const { app, appOf } = useApps();
  const [technical] = useTechnical();
  const [scope, setScope] = useScope("team");

  const id = me.person.id;
  const items = useMemo(
    () =>
      itemsOf(
        {
          tickets: tickets.data ?? none,
          progress: progress.data ?? none,
          cards: inbox.data?.cards ?? none,
          people: people.data ?? none,
          releases: releases?.data,
          ideas: ideas?.data,
        },
        id,
      ),
    [
      tickets.data,
      progress.data,
      inbox.data,
      people.data,
      releases?.data,
      ideas?.data,
      id,
    ],
  );

  const [path = "", query = ""] = address.split("?", 2);
  const params = new URLSearchParams(query);
  const layout = params.get("layout") === "board" ? "board" : "list";
  // Cancelled tickets show only while the filter asks for them.
  const asked = params.getAll("f.stage").includes("cancelled");
  const visible = (item: Item) => asked || item.ticket.state !== "cancelled";

  const ofApp = app
    ? items.filter((item) => item.ticket.appId === app.id)
    : items;
  const here = ofApp.filter(visible);

  /** Each value once, with its label. */
  const unique = (of: (item: Item) => [string, string] | undefined) => [
    ...new Map(
      ofApp.flatMap((item) => {
        const one = of(item);
        return one ? [one] : [];
      }),
    ),
  ];
  const options = (all: [string, string][]) =>
    all.map(([value, label]) => ({ value, label }));
  const filter = (
    key: string,
    label: string,
    all: [string, string][],
    match: (item: Item, value: string) => boolean,
  ): Filter<Item> => ({
    key,
    label,
    options: options(all),
    match: (item, value) => visible(item) && match(item, value),
  });

  const present = new Set<string>(ofApp.map((item) => item.ticket.state));
  const stages = [...columns.map((c) => c.state), "cancelled" as const].filter(
    (state) => present.has(state),
  );
  const parts = [...new Set(ofApp.flatMap((item) => item.ticket.parts))];

  const filters: Filter<Item>[] = [
    filter(
      "state",
      "State",
      [
        ["you", "Needs you"],
        ...(me.alone
          ? []
          : [["person", "Waits for a person"] as [string, string]]),
        ["stuck", "Stuck"],
        ["working", "Agents working"],
      ],
      (item, value) =>
        value === "you"
          ? item.needs > 0
          : value === "person"
            ? item.asked
            : value === "stuck"
              ? item.stuck
              : item.working > 0,
    ),
    {
      key: "stage",
      label: "Stage",
      options: stages.map((value) => ({ value, label: stateName(value) })),
      match: (item, value) => item.ticket.state === value,
    },
    ...(releases?.data
      ? [
          filter(
            "release",
            "Release",
            unique((item) =>
              item.release
                ? [
                    item.release.number,
                    `${item.release.number} · ${item.release.name}`,
                  ]
                : ["none", "No release"],
            ),
            (item, value) => (item.release?.number ?? "none") === value,
          ),
        ]
      : []),
    filter(
      "part",
      "Work by",
      parts.map((p) => [p, partName(p, technical)]),
      (item, value) => item.ticket.parts.includes(value),
    ),
    filter(
      "kind",
      "Kind of work",
      (Object.keys(kindNames) as Ticket["kind"][])
        .filter((kind) => ofApp.some((item) => item.ticket.kind === kind))
        .map((kind) => [kind, kindNames[kind]]),
      (item, value) => item.ticket.kind === value,
    ),
    ...(me.alone
      ? []
      : [
          filter(
            "owner",
            "Owner",
            unique((item) =>
              item.owner ? [item.owner.id, item.owner.name] : undefined,
            ),
            (item, value) => item.ticket.ownerId === value,
          ),
        ]),
  ];

  const groupings = [
    ...(releases?.data ? [{ value: "release", label: "Release" }] : []),
    ...(ideas?.data ? [{ value: "idea", label: "Idea" }] : []),
    ...(me.alone ? [] : [{ value: "owner", label: "Owner" }]),
    { value: "none", label: "No grouping" },
  ];
  // The board starts without lanes.
  if (layout === "board") groupings.unshift(...groupings.splice(-1));
  const view = useView<Item>({ groups: groupings, filters });

  const search = view.search.trim().toLowerCase();
  const searched = ofApp.filter(
    (item) =>
      item.words.includes(search) &&
      (scope === "team" || mine(item.ticket, me, item.needs > 0)),
  );
  const left = sorted(
    searched.filter((item) => visible(item) && view.passes(item)),
  );
  const cut = left.length < here.length;
  const costs = may(me, "costs", "view");
  const groups = groupsOf(left, view.group as Grouping, {
    today: new Date(),
    all: here,
    cut,
    costs,
  });

  const needs = left.filter((item) => item.needs > 0).length;
  const total = count(here.length, "ticket");
  const head = [
    app?.name ?? "All apps",
    cut ? `${left.length} of ${total}` : total,
    needs > 0 && needYou(needs),
  ]
    .filter(Boolean)
    .join(" · ");

  const loading = [tickets, progress, inbox, people, releases, ideas].some(
    (one) => one?.loading,
  );
  const ready = !!tickets.data && !loading;

  const choose = (next: string) => {
    const to = new URLSearchParams(location.search);
    if (next === "board") to.set("layout", next);
    else to.delete("layout");
    const text = to.toString();
    go(text ? `${path}?${text}` : path, true);
  };
  // `?new` in the address is the open dialog, so that a link can open it.
  const creating = params.has("new");
  const create = () =>
    go(`${path}?${[query, "new"].filter(Boolean).join("&")}`, true);
  const closeNew = () => {
    const to = new URLSearchParams(location.search);
    to.delete("new");
    const text = to.toString();
    go(text ? `${path}?${text}` : path, true);
  };
  const button = useRef<HTMLButtonElement>(null);
  const wasCreating = useRef(false);
  useEffect(() => {
    const closed = wasCreating.current && !creating;
    wasCreating.current = creating;
    // After the dialog has let go of the focus.
    if (closed) setTimeout(() => button.current?.focus());
  }, [creating]);
  const reload = () => {
    for (const one of [tickets, progress, inbox, people, releases, ideas]) {
      one?.reload();
    }
  };

  const shared = {
    groups,
    costs,
    alone: me.alone,
    technical,
    onOpen: (number: string) => go(`/tickets/${number}`),
    go,
  };

  return (
    <div className={styles.page}>
      <ListHead
        title="Tickets"
        {...(ready && { count: head })}
        text="Build what was decided. Agents take tickets from plan to merge."
        search={{
          label: "Search tickets",
          value: view.search,
          onValueChange: view.setSearch,
        }}
        view={<ViewOptions view={view} items={searched} />}
        scope={{ value: scope, onChange: setScope }}
        actions={
          <>
            <Button ref={button} variant="main" onClick={create}>
              <Icon name="plus" />
              New ticket
            </Button>
            <ViewSwitch
              label="Layout"
              options={[
                { value: "board", label: "Board", icon: "board" },
                { value: "list", label: "List", icon: "tickets" },
              ]}
              value={layout}
              onValueChange={choose}
            />
          </>
        }
      />
      <div className={styles.body}>
        <ListState
          loading={loading}
          error={
            tickets.error ??
            (tickets.old ? "The newest did not come." : undefined)
          }
          onRetry={reload}
          total={ready ? here.length : undefined}
          shown={left.length}
          empty={{
            title: "No tickets yet",
            text: "Tickets appear when an idea is split or a bug is written down.",
          }}
          search={view.search}
          onClear={() => {
            view.clear();
            setScope("team");
          }}
          offline={connection.state !== "online"}
        >
          {layout === "board" ? (
            <div className={styles.board}>
              <Cards {...shared} appOf={appOf} />
            </div>
          ) : (
            <div className={styles.list}>
              <List {...shared} />
            </div>
          )}
        </ListState>
      </div>
      {creating && <NewTicket releases={releases?.data} onClose={closeNew} />}
    </div>
  );
}
