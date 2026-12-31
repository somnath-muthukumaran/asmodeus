import {
  type Idea,
  type IdeasProgress,
  type Inbox,
  may,
  type PersonShort,
  type Release,
  type Ticket,
} from "@asmodeus/contracts";
import { Button, Icon, ViewSwitch } from "@asmodeus/ui";
import { useEffect, useMemo, useRef, useState } from "react";
import { useLoaded, useSession } from "../../lib/session.ts";
import { Asked, type Loaded, useSeen } from "../../parts/Asked.tsx";
import { useApps } from "../../parts/apps.ts";
import { useParts } from "../../parts/context.ts";
import { ListHead } from "../../parts/ListHead.tsx";
import { ListState } from "../../parts/ListState.tsx";
import { mine, useScope } from "../../parts/scope.ts";
import { ViewOptions } from "../../parts/ViewOptions.tsx";
import { useView } from "../../parts/view.ts";
import { ToHome } from "../home/first-day/Empty.tsx";
import { count, needYou } from "../tickets/words.ts";
import { Cards } from "./Cards.tsx";
import { useCommands } from "./commands.tsx";
import styles from "./Ideas.module.css";
import { List } from "./List.tsx";
import { NotGoing } from "./NotGoing.tsx";
import { NewIdea } from "./new/NewIdea.tsx";
import { Peek } from "./Peek.tsx";
import {
  type Grouping,
  groupsOf,
  type Item,
  isOff,
  itemsOf,
  sorted,
} from "./rows.ts";
import { preparing as beingPrepared } from "./words.ts";

export function Ideas() {
  const seen = useSeen();
  return (
    <Asked<Ticket[]> when={seen("/tickets")} path="/tickets" kinds={["ticket"]}>
      {(tickets) => (
        <Asked<Release[]>
          when={seen("/releases")}
          path="/releases"
          kinds={["release"]}
        >
          {(releases) => <Page tickets={tickets} releases={releases} />}
        </Asked>
      )}
    </Asked>
  );
}

const none: never[] = [];

function Page({
  tickets,
  releases,
}: {
  tickets: Loaded<Ticket[]>;
  releases: Loaded<Release[]>;
}) {
  const { me, address, go } = useParts();
  const { connection } = useSession();
  const ideas = useLoaded<Idea[]>("/ideas", ["idea"]);
  const progress = useLoaded<IdeasProgress>("/idea-progress", [
    "idea",
    "stage_run",
    "job",
  ]);
  const inbox = useLoaded<Inbox>("/inbox", ["decision", "idea"]);
  const people = useLoaded<PersonShort[]>("/people", ["person"]);
  const { app, appOf } = useApps();
  const [scope, setScope] = useScope("team");
  const [peek, setPeek] = useState<string>();

  const id = me.person.id;
  const items = useMemo(
    () =>
      itemsOf(
        {
          ideas: ideas.data ?? none,
          progress: progress.data?.ideas ?? none,
          cards: inbox.data?.cards ?? none,
          people: people.data ?? none,
          tickets: tickets?.data,
          releases: releases?.data,
        },
        { me: id, now: new Date(), alone: me.alone },
      ),
    [
      ideas.data,
      progress.data,
      inbox.data,
      people.data,
      tickets?.data,
      releases?.data,
      id,
      me.alone,
    ],
  );

  const all = [ideas, progress, inbox, people, tickets, releases];
  const reload = () => {
    for (const one of all) one?.reload();
  };
  const { commands, dialog } = useCommands(people.data ?? none, reload);

  const [path = "", query = ""] = address.split("?", 2);
  const params = new URLSearchParams(query);
  const layout = params.get("layout") === "list" ? "list" : "board";
  const groupings = [
    { value: "horizon", label: "Horizon" },
    { value: "goal", label: "Goal" },
    ...(me.alone ? [] : [{ value: "owner", label: "Owner" }]),
    { value: "none", label: "No grouping" },
  ];
  // The board starts without lanes.
  if (layout === "board") groupings.unshift(...groupings.splice(-1));
  const view = useView<Item>({ groups: groupings });

  const here = items.filter((item) => !app || item.idea.appId === app.id);
  const search = view.search.trim().toLowerCase();
  const found = here.filter(
    (item) =>
      item.words.includes(search) &&
      (scope === "team" || mine(item.idea, me, item.needs > 0)),
  );
  const open = here.filter((item) => !isOff(item));
  const left = sorted(found.filter((item) => !isOff(item)));
  const groups = groupsOf(left, view.group as Grouping);

  const hidden = (progress.data?.preparing ?? [])
    .filter((one) => !app || one.appId === app.id)
    .reduce((sum, one) => sum + one.ideas, 0);
  const early = me.alone || may(me, "early", "view");

  const needs = left.filter((item) => item.needs > 0).length;
  const total = count(open.length, "idea");
  const head = [
    app?.name ?? "All apps",
    left.length < open.length ? `${left.length} of ${total}` : total,
    needs > 0 && needYou(needs),
  ]
    .filter(Boolean)
    .join(" · ");

  const loading = all.some((one) => one?.loading);
  const ready = !!ideas.data && !loading;

  const choose = (next: string) => {
    const to = new URLSearchParams(location.search);
    if (next === "list") to.set("layout", next);
    else to.delete("layout");
    // Each layout starts with a grouping of its own.
    to.delete("group");
    const text = to.toString();
    go(text ? `${path}?${text}` : path, true);
  };
  const openIt = ({ idea }: { idea: Idea }) =>
    ["draft", "new", "declined"].includes(idea.state)
      ? setPeek(idea.id)
      : go(`/ideas/${idea.number}`);
  // `?new` in the address is the open form, so that a link can open it.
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
    // After the form has let go of the focus.
    if (closed) setTimeout(() => button.current?.focus());
  }, [creating]);
  const peeked = items.find((item) => item.idea.id === peek);

  const shared = {
    groups,
    alone: me.alone,
    commands,
    onOpen: openIt,
    onTickets:
      tickets &&
      ((item: Item) => go(`/tickets?group=idea&q=${item.idea.number}`)),
  };

  return (
    <div className={styles.page}>
      <ListHead
        title="Ideas"
        {...(ready && { count: head })}
        text={
          hidden
            ? beingPrepared(hidden)
            : "Decide what to build. Ideas become requirements, screens and a plan with a price, then tickets."
        }
        search={{
          label: "Search ideas",
          value: view.search,
          onValueChange: view.setSearch,
        }}
        view={<ViewOptions view={view} items={left} />}
        scope={{ value: scope, onChange: setScope }}
        actions={
          <>
            <Button ref={button} variant="main" onClick={create}>
              <Icon name="plus" />
              {may(me, "start", "on") ? "New idea" : "Suggest an idea"}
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
            ideas.error ??
            progress.error ??
            (ideas.old || progress.old ? "The newest did not come." : undefined)
          }
          onRetry={reload}
          total={ready && progress.data ? open.length + hidden : undefined}
          shown={left.length + (search || scope === "mine" ? 0 : hidden)}
          empty={{
            title: app ? `No ideas in ${app.name} yet` : "No ideas yet",
            text: "Write one down, or describe it in a chat on Home.",
            action: <ToHome label="Start with a sentence" />,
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
              <Cards
                {...shared}
                appOf={appOf}
                early={early}
                preparing={hidden}
              />
            </div>
          ) : (
            <div className={styles.list}>
              <List {...shared} />
            </div>
          )}
        </ListState>
      </div>
      {ready && (
        <NotGoing
          items={sorted(found.filter(isOff))}
          searching={!!search}
          commands={commands}
          onOpen={openIt}
        />
      )}
      {(creating || peeked?.idea.state === "draft") && (
        <NewIdea
          key={creating ? "new" : peeked?.idea.id}
          saved={creating ? undefined : peeked?.idea}
          ideas={ideas.data ?? none}
          onOpen={(idea) => {
            if (creating) closeNew();
            openIt({ idea });
          }}
          onChanged={reload}
          onClose={creating ? closeNew : () => setPeek(undefined)}
        />
      )}
      {peeked && !creating && peeked.idea.state !== "draft" && (
        <Peek
          item={peeked}
          commands={commands}
          onClose={() => setPeek(undefined)}
        />
      )}
      {dialog}
    </div>
  );
}
