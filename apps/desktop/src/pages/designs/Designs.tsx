import type {
  Designs as All,
  AppShort,
  Idea,
  Inbox,
  PersonShort,
} from "@asmodeus/contracts";
import {
  Board,
  type BoardCardData,
  Button,
  LinkButton,
  lettersOf,
  RowList,
  ScreenPicture,
  ScreenPictures,
  Status,
  ViewSwitch,
} from "@asmodeus/ui";
import { useMemo } from "react";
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
import listStyles from "../tickets/Tickets.module.css";
import { count, listed, needYou } from "../tickets/words.ts";
import styles from "./Designs.module.css";
import {
  type Column,
  draws,
  filesOf,
  flowsOf,
  type Item,
  isDesigner,
  itemsOf,
  stateWords,
} from "./rows.ts";

const none: never[] = [];

const columns = [
  { id: "none", title: "Needs screens", tone: "neutral" },
  { id: "design", title: "Being designed", tone: "info" },
  { id: "wait", title: "Waits for a yes", tone: "warn" },
  { id: "signed", title: "Signed", tone: "good" },
] as const satisfies { id: Column; title: string; tone: string }[];

export function Designs() {
  const seen = useSeen();
  return (
    <Asked<Idea[]> when={seen("/ideas")} path="/ideas" kinds={["idea"]}>
      {(ideas) => <Page ideas={ideas} />}
    </Asked>
  );
}

function Page({ ideas }: { ideas: Loaded<Idea[]> }) {
  const { me, address, go } = useParts();
  const { api, connection } = useSession();
  const designs = useLoaded<All>("/designs", [
    "screen",
    "idea",
    "ticket",
    "document",
    "decision",
    "job",
  ]);
  const inbox = useLoaded<Inbox>("/inbox", ["decision"]);
  const people = useLoaded<PersonShort[]>("/people", ["person"]);
  const { app, appOf } = useApps();
  const [scope, setScope] = useScope("team");
  const [path = "", query = ""] = address.split("?", 2);
  const byFile = new URLSearchParams(query).get("by") === "file";

  const items = useMemo(
    () =>
      designs.data
        ? itemsOf(designs.data, {
            cards: inbox.data?.cards ?? none,
            people: people.data ?? none,
            ideas: ideas?.data ?? none,
            me,
          })
        : none,
    [designs.data, inbox.data, people.data, ideas?.data, me],
  );
  const view = useView<Item>({
    groups: [
      { value: "none", label: "No grouping" },
      ...(ideas ? [{ value: "idea", label: "Idea" }] : []),
      ...(me.alone ? [] : [{ value: "owner", label: "Owner" }]),
      ...(app ? [] : [{ value: "app", label: "App" }]),
    ],
  });

  const search = view.search.trim().toLowerCase();
  const ofApp = (one: { appId: string }) => !app || one.appId === app.id;
  const here = items.filter((one) => ofApp(one.item));
  const left = here.filter(
    (one) =>
      one.words.includes(search) &&
      (scope === "team" || mine(one.item, me, one.needs)),
  );

  /** The tickets that a drawn screen belongs to. */
  const users = (id: string) =>
    items.filter((one) => one.item.screens.some((s) => s.screenId === id));
  const files = (designs.data?.screens ?? none).filter(ofApp);
  const shownFiles = files.filter((one) => {
    const of = users(one.id);
    return (
      [one.name, one.flow, one.folder, ...of.map((u) => u.item.number)]
        .concat(filesOf(one).map((f) => f.name))
        .join(" ")
        .toLowerCase()
        .includes(search) &&
      (scope === "team" ||
        isDesigner(me) ||
        of.some((u) => mine(u.item, me, u.needs)))
    );
  });

  const open = (to: Record<string, string>) =>
    go(`/designs/workspace?${new URLSearchParams(to)}`);
  const openItem = ({ item }: Item, screen?: string) =>
    open({
      [item.itemKind]: item.number,
      ...(screen && { screen }),
    });

  const all = byFile ? files : here;
  const shown = byFile ? shownFiles : left;
  const needs = byFile ? 0 : left.filter((one) => one.needs).length;
  const total = byFile
    ? count(files.length, "screen")
    : listed(
        (["ticket", "idea"] as const).flatMap((kind) => {
          const n = here.filter((one) => one.item.itemKind === kind).length;
          return n ? [count(n, kind)] : [];
        }),
      );
  const loading = [designs, inbox, people, ideas].some((one) => one?.loading);
  const ready = !!designs.data && !loading;

  const choose = (next: string) => {
    const to = new URLSearchParams(location.search);
    if (next === "file") to.set("by", next);
    else to.delete("by");
    const text = to.toString();
    go(text ? `${path}?${text}` : path, true);
  };

  return (
    <div className={listStyles.page}>
      <ListHead
        title="Designs"
        {...(ready && {
          count: [
            app?.name ?? "All apps",
            shown.length < all.length ? `${shown.length} of ${total}` : total,
            needs > 0 && needYou(needs),
          ]
            .filter(Boolean)
            .join(" · "),
        })}
        text={
          byFile
            ? "The HTML files in docs/design. Open one to preview it."
            : "Screens for each ticket. Open a ticket to preview, comment and decide."
        }
        search={{
          label: byFile ? "Search files" : "Search designs",
          value: view.search,
          onValueChange: view.setSearch,
        }}
        view={!byFile && <ViewOptions view={view} items={left} />}
        scope={{ value: scope, onChange: setScope }}
        actions={
          <ViewSwitch
            label="Browse by"
            options={[
              { value: "ticket", label: "Tickets", icon: "board" },
              { value: "file", label: "Files", icon: "knowledge" },
            ]}
            value={byFile ? "file" : "ticket"}
            onValueChange={choose}
          />
        }
      />
      <div className={listStyles.body}>
        <ListState
          loading={loading}
          error={
            designs.error ??
            (designs.old ? "The newest did not come." : undefined)
          }
          onRetry={() => {
            for (const one of [designs, inbox, people, ideas]) one?.reload();
          }}
          total={ready ? all.length : undefined}
          shown={shown.length}
          empty={
            byFile
              ? {
                  title: "No screens are drawn yet",
                  text: "Every HTML file in docs/design of a repository appears here by itself.",
                  action: <ToHome />,
                }
              : {
                  title: "Nothing needs screens",
                  text: "Ideas and tickets that change a screen appear here.",
                  action: <ToHome />,
                }
          }
          search={view.search}
          onClear={() => {
            view.clear();
            setScope("team");
          }}
          viewOnly={draws(me) ? undefined : "designs"}
          offline={connection.state !== "online"}
        >
          {byFile ? (
            <div className={listStyles.list}>
              <RowList
                label="Design files"
                titleHeader="Screen"
                columns={[
                  { header: "Status", width: "9rem" },
                  { header: "Files", width: "minmax(8rem, 1fr)" },
                  { header: "Ticket", width: "6rem" },
                  { header: "Version", width: "4.5rem", align: "end" },
                ]}
                groups={flowsOf(shownFiles).map((flow) => ({
                  id: flow.id,
                  title: flow.name,
                  line: [
                    flow.path,
                    !app && appOf(flow.screens[0]?.appId ?? "")?.name,
                    count(flow.screens.length, "screen"),
                  ]
                    .filter(Boolean)
                    .join(" · "),
                  rows: flow.screens.map((one) => {
                    const { tone, word } = stateWords[one.state];
                    const of = users(one.id)[0];
                    const main = one.files.main ?? one.files.empty;
                    return {
                      id: one.id,
                      title: one.name,
                      note: `${one.folder.split("/").at(-1)}/`,
                      lead: (
                        <span className={styles.small}>
                          <ScreenPicture
                            address={main?.address && api.at(main.address)}
                          />
                        </span>
                      ),
                      cells: [
                        <Status
                          key="state"
                          tone={tone === "quiet" ? "neutral" : tone}
                          word={word}
                        />,
                        <span key="files" className={styles.files}>
                          {filesOf(one).map(({ state, name }) => (
                            <Button
                              key={state}
                              aria-label={`Open ${name} of ${one.name}`}
                              onClick={() => open({ file: one.id, state })}
                            >
                              {name}
                            </Button>
                          ))}
                        </span>,
                        of && (
                          <LinkButton
                            key="ticket"
                            aria-label={`Open every screen of ${of.item.number}`}
                            onClick={() => openItem(of)}
                          >
                            {of.item.number}
                          </LinkButton>
                        ),
                        `v${one.version}`,
                      ],
                    };
                  }),
                }))}
                onOpen={(id) => open({ file: id })}
              />
            </div>
          ) : (
            <div className={listStyles.board}>
              <Cards
                items={left}
                group={view.group ?? "none"}
                alone={me.alone}
                appOf={appOf}
                at={api.at}
                onOpen={openItem}
                onStart={draws(me) ? openItem : undefined}
              />
            </div>
          )}
        </ListState>
      </div>
    </div>
  );
}

function Cards({
  items,
  group,
  alone,
  appOf,
  at,
  onOpen,
  onStart,
}: {
  items: Item[];
  group: string;
  alone: boolean;
  appOf: (id: string) => AppShort | undefined;
  at: (path: string) => string;
  onOpen: (item: Item, screen?: string) => void;
  /** Left out for those who only look. */
  onStart: ((item: Item) => void) | undefined;
}) {
  /** The lane of an item, with its title. */
  const laneOf = ({ idea, owner, item }: Item): [string, string] =>
    group === "idea"
      ? idea
        ? [idea.id, `${idea.number} · ${idea.title}`]
        : ["", "No idea"]
      : group === "owner"
        ? [item.ownerId, owner?.name ?? "Nobody"]
        : [item.appId, appOf(item.appId)?.name ?? "Another app"];
  const lanes = group === "none" ? undefined : new Map(items.map(laneOf));

  const cardOf = (one: Item): BoardCardData => {
    const { item, owner, signed } = one;
    const app = appOf(item.appId);
    return {
      id: item.itemId,
      number: item.number,
      ...(app && { tag: lettersOf(app.name), tagName: app.name }),
      title: item.title,
      line: one.line,
      ...(lanes && { lane: laneOf(one)[0] }),
      ...(!alone && owner && { avatar: { name: owner.name } }),
      ...(item.screens.length > 0 && {
        progress: {
          label: "Signed",
          value: signed,
          max: item.screens.length,
          valueText: `${signed}/${item.screens.length}`,
        },
        pictures: (
          <ScreenPictures
            label={`Screens of ${item.number}`}
            empty="No file yet"
            pictures={item.screens.map((s) => {
              const files = one.drawn.get(s.rowId)?.files;
              const address = (files?.main ?? files?.empty)?.address;
              return {
                id: s.rowId,
                name: s.name,
                state: stateWords[s.state],
                address: address && at(address),
              };
            })}
            onOpen={(id) => onOpen(one, id)}
          />
        ),
      }),
      ...(one.column === "none" &&
        onStart && {
          actions: (
            <Button
              aria-label={`Start designing ${item.number}`}
              onClick={() => onStart(one)}
            >
              Start designing
            </Button>
          ),
        }),
    };
  };

  return (
    <Board
      key={group}
      label="Designs"
      onOpen={(id) => {
        const one = items.find((i) => i.item.itemId === id);
        if (one) onOpen(one);
      }}
      columns={columns.map((column) => ({
        ...column,
        empty: "Nothing here",
        cards: items
          .filter((one) => one.column === column.id)
          .sort((a, b) => Number(b.needs) - Number(a.needs))
          .map(cardOf),
      }))}
      {...(lanes && {
        lanes: [...lanes].map(([id, title]) => {
          const own = items.filter((one) => laneOf(one)[0] === id);
          const needs = own.filter((one) => one.needs).length;
          return {
            id,
            title,
            line: count(own.length, "item"),
            ...(needs > 0 && {
              flags: [{ tone: "you" as const, word: needYou(needs) }],
            }),
          };
        }),
      })}
    />
  );
}
