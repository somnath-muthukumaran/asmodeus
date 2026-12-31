// Who changed or decided what, and when. The filters stand in the address.
import type {
  ActivityEntry,
  ActivityList,
  PersonShort,
} from "@asmodeus/contracts";
import {
  Button,
  History,
  type HistoryRow,
  Icon,
  PageHead,
  PickMenu,
  ViewSwitch,
} from "@asmodeus/ui";
import { useRef, useState } from "react";
import { useLoaded, useSession } from "../../../lib/session.ts";
import { useApps } from "../../../parts/apps.ts";
import { useParts } from "../../../parts/context.ts";
import { ListState } from "../../../parts/ListState.tsx";
import { useRun } from "../../home/useRun.ts";
import styles from "../Settings.module.css";
import own from "./Activity.module.css";
import {
  amountsHidden,
  dayName,
  details,
  didWhat,
  keyOf,
  kinds,
  linkOf,
  restoring,
  timeOf,
} from "./words.ts";

const page = "/settings/activity";
const organisation = "organisation";

export function Activity() {
  const { me, address, go, back } = useParts();
  const { api, connection } = useSession();
  const { apps, appOf } = useApps();
  const people = useLoaded<PersonShort[]>("/people", ["person"]).data ?? [];
  const params = new URLSearchParams(address.split("?", 2)[1] ?? "");
  const kind = kinds.find((one) => one.value === params.get("kind"))?.value;
  const wanted = {
    ...(kind && !(me.alone && kind === "people") && { kind }),
    ...(params.get("app") && { appId: params.get("app") ?? "" }),
    ...(params.get("person") &&
      !me.alone && { personId: params.get("person") ?? "" }),
  };
  const query = new URLSearchParams(wanted).toString();
  const filtered = query !== "";
  const { data, error, reload } = useLoaded<ActivityList>(
    `/activity${query && `?${query}`}`,
    ["organisation", "app", "person", "decision"],
  );

  // What was loaded stays while new entries come in at the top.
  const [older, setOlder] = useState<{ query: string; next?: number }>();
  const known = useRef({ query, entries: new Map<string, ActivityEntry>() });
  if (known.current.query !== query) {
    known.current = { query, entries: new Map() };
  }
  for (const entry of data?.entries ?? []) {
    known.current.entries.set(keyOf(entry), entry);
  }
  const next = older?.query === query ? older.next : data?.next;
  const more = useRun();
  const loadMore = () =>
    more.run(async () => {
      const list = await api.request<ActivityList>(
        `/activity?${new URLSearchParams({ ...wanted, before: String(next) })}`,
      );
      if (known.current.query !== query) return;
      for (const entry of list.entries) {
        known.current.entries.set(keyOf(entry), entry);
      }
      setOlder({ query, ...(list.next !== undefined && { next: list.next }) });
    });

  const to = (change: { kind?: string; app?: string; person?: string }) => {
    const all = {
      kind: wanted.kind ?? "",
      app: wanted.appId ?? "",
      person: wanted.personId ?? "",
      ...change,
    };
    const set = Object.entries(all).filter(([, value]) => value);
    const search = new URLSearchParams(set).toString();
    go(search ? `${page}?${search}` : page, true);
  };
  const clear = () => to({ kind: "", app: "", person: "" });
  const nameOf = (id: string) =>
    people.find((one) => one.id === id)?.name ?? "Somebody";
  const appName = (id?: string) =>
    !id || id === organisation
      ? "Organisation"
      : (appOf(id)?.name ?? "An app that is gone");

  const now = new Date();
  const entries = [...known.current.entries.values()].sort(
    (a, b) =>
      Date.parse(b.at) - Date.parse(a.at) ||
      b.number - a.number ||
      (a.change ?? 0) - (b.change ?? 0),
  );
  const days: { id: string; heading: string; rows: HistoryRow[] }[] = [];
  for (const entry of entries) {
    const at = new Date(entry.at);
    const heading = dayName(at, now);
    if (days.at(-1)?.heading !== heading) {
      days.push({ id: at.toDateString(), heading, rows: [] });
    }
    const name =
      entry.personId === me.person.id ? me.person.name : nameOf(entry.personId);
    days.at(-1)?.rows.push({
      id: keyOf(entry),
      person: name,
      who: entry.personId === me.person.id ? "You" : name,
      text: didWhat(entry),
      place: appName(entry.appId),
      time: timeOf(at),
      content: (
        <Entry
          entry={entry}
          app={appName(entry.appId)}
          standsInFor={entry.standingInForId && nameOf(entry.standingInForId)}
          reload={reload}
        />
      ),
    });
  }

  const everywhere = { value: "", label: "All apps" };
  const everyone = { value: "", label: "Everyone" };
  const menus = [
    {
      title: "App",
      value: wanted.appId ?? "",
      shown: wanted.appId ? appName(wanted.appId) : everywhere.label,
      options: [
        everywhere,
        ...apps.map(({ id, name }) => ({ value: id, label: name })),
        { value: organisation, label: "Organisation" },
      ],
      onPick: (app: string) => to({ app }),
    },
    ...(me.alone
      ? []
      : [
          {
            title: "Person",
            value: wanted.personId ?? "",
            shown: wanted.personId ? nameOf(wanted.personId) : everyone.label,
            options: [
              everyone,
              ...people.map(({ id, name }) => ({ value: id, label: name })),
            ],
            onPick: (person: string) => to({ person }),
          },
        ]),
  ];

  return (
    <div className={styles.page}>
      <PageHead
        title="Activity"
        text="Who changed or decided what, and when. Open a line to see more."
        {...(back && { back })}
      />
      <div className={styles.scroll}>
        <div className={styles.detail}>
          <div className={own.bar}>
            <ViewSwitch
              label="Kind"
              options={kinds.filter(
                (one) => !me.alone || one.value !== "people",
              )}
              value={wanted.kind ?? ""}
              onValueChange={(value) => to({ kind: value })}
            />
            {menus.map((menu) => (
              <PickMenu
                key={menu.title}
                title={menu.title}
                options={menu.options}
                value={menu.value}
                onPick={menu.onPick}
                trigger={
                  <Button aria-label={`${menu.title}: ${menu.shown}`}>
                    {menu.shown}
                    <Icon name="chevron" />
                  </Button>
                }
              />
            ))}
            {filtered && (
              <Button variant="quiet" onClick={clear}>
                Clear
              </Button>
            )}
          </div>
          <ListState
            loading={!data && !error}
            error={error}
            onRetry={reload}
            total={data && (filtered ? 1 : entries.length)}
            shown={entries.length}
            onClear={clear}
            empty={{
              title: "Nothing was changed or decided yet",
              text: "Every decision and every change of a setting is listed here.",
            }}
            offline={connection.state !== "online"}
          >
            <History days={days} />
            {next !== undefined && (
              <div>
                <Button busy={more.busy} onClick={loadMore}>
                  Show older
                </Button>
              </div>
            )}
            {more.refused && (
              <p className={styles.refused} role="alert">
                {more.refused}
              </p>
            )}
            <p className={styles.small}>
              Kept for as long as the organisation exists. What agents did is in
              Running.
            </p>
          </ListState>
        </div>
      </div>
    </div>
  );
}

function Entry({
  entry,
  app,
  standsInFor,
  reload,
}: {
  entry: ActivityEntry;
  app: string;
  standsInFor: string | undefined;
  reload: () => void;
}) {
  const { me, go, ask, done } = useParts();
  const { api, connection } = useSession();
  const { busy, refused, run } = useRun();
  const rows = details(entry);
  const { can, note } = restoring(entry, me);
  const link = linkOf(entry, me);
  const send = async () => {
    await api.request(`/activity/${entry.number}/restore`, {
      method: "POST",
      body: { change: entry.change ?? 0 },
    });
    reload();
    done("The old setting holds again. This is a line of its own here.");
  };
  // Going back can also stop work.
  const archives =
    entry.setting?.setting === "archived" && entry.setting.before === true;
  const restore = () =>
    archives
      ? ask({
          title: `Archive ${app} again?`,
          text: "Agents stop at a safe point and nothing new starts. Tickets, docs and history become read-only. You can restore it any time.",
          confirmLabel: `Archive ${app}`,
          run: send,
        })
      : run(send);
  return (
    <div className={own.entry}>
      {rows.length > 0 && (
        <dl className={own.values}>
          {rows.map(([name, value]) => (
            <div key={name}>
              <dt>{name}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      )}
      {amountsHidden(entry) && (
        <p className={styles.text}>
          The amounts are for those who may see costs.
        </p>
      )}
      {entry.decision && (
        <p className={styles.text}>{entry.decision.question}</p>
      )}
      {entry.note && <p className={styles.text}>“{entry.note}”</p>}
      {standsInFor && (
        <p className={styles.small}>Stood in for {standsInFor}.</p>
      )}
      {(can || link || note) && (
        <div className={own.foot}>
          {can && (
            <Button
              busy={busy}
              disabled={connection.state !== "online"}
              onClick={restore}
            >
              Restore
            </Button>
          )}
          {link && <Button onClick={() => go(link.path)}>{link.label}</Button>}
          {note && <span className={styles.small}>{note}</span>}
        </div>
      )}
      {refused && (
        <p className={styles.refused} role="alert">
          {refused}
        </p>
      )}
    </div>
  );
}
