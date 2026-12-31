// Everything that agents do now.

import {
  type CommandAnswer,
  may,
  type PersonShort,
  type RunList,
  type RunRow,
} from "@asmodeus/contracts";
import {
  Button,
  Mark,
  PageState,
  RowList,
  type RowListColumn,
  type RowListRow,
} from "@asmodeus/ui";
import { useRef } from "react";
import { pageAt, sees } from "../../app/pages.ts";
import { whoCan } from "../../app/words.ts";
import { useLoaded, useSession } from "../../lib/session.ts";
import { useApps } from "../../parts/apps.ts";
import { useParts } from "../../parts/context.ts";
import { WaitsForYes } from "../../parts/first-work/FirstWork.tsx";
import { ListHead } from "../../parts/ListHead.tsx";
import { ListState } from "../../parts/ListState.tsx";
import { useScope } from "../../parts/scope.ts";
import { useTechnical } from "../../parts/technical.tsx";
import { ViewOptions } from "../../parts/ViewOptions.tsx";
import { useView } from "../../parts/view.ts";
import { useRun } from "../home/useRun.ts";
import { runName } from "../tickets/ticket/words.ts";
import { count, partName, someNotKnown, spent } from "../tickets/words.ts";
import { Capacity } from "./Capacity.tsx";
import styles from "./Running.module.css";
import {
  agentOf,
  clock,
  countLine,
  elsewhereText,
  type Grouping,
  groupsOf,
  isEnded,
  isMine,
  matches,
  modelName,
  needsAttention,
  providerName,
  statusOf,
  timeOf,
  whose,
} from "./rows.ts";
import { RunPanel } from "./run/RunPanel.tsx";
import { useFresh } from "./run/useFresh.ts";

const groupings = [
  { value: "status", label: "By status" },
  { value: "ticket", label: "By ticket" },
  { value: "agent", label: "By agent" },
];

const columns: RowListColumn[] = [
  { header: "Model and computer", width: "minmax(7rem, 13rem)" },
  { header: "Time and cost", width: "minmax(6rem, 7.5rem)", align: "end" },
];

/** Beside an open run they take a share, so that the names keep their room. */
const narrow: RowListColumn[] = columns.map((column, at) => ({
  ...column,
  width: at === 0 ? "minmax(0, 24%)" : "minmax(0, 18%)",
}));

export function Running() {
  const { me, address, go, ask, done } = useParts();
  const { connection, outbox } = useSession();
  const list = useLoaded<RunList>("/runs", [
    "job",
    "stage_run",
    "decision",
    "ticket",
    "task",
    "idea",
    "organisation",
    "cost_line",
  ]);
  const people = useLoaded<PersonShort[]>("/people", ["person"]);
  const { app, apps } = useApps();
  const [technical] = useTechnical();
  const [scope, setScope] = useScope("team");
  const view = useView({ groups: groupings });
  const continuing = useRun();

  const data = list.data;
  const runs = data?.runs ?? [];
  const persons = people.data ?? [];
  const id = me.person.id;
  const now = new Date();
  const online = connection.state === "online";
  useFresh(online && (data?.working ?? 0) > 0, list.reload);

  const ofApp = app ? runs.filter((run) => run.appId === app.id) : runs;
  const elsewhere = app
    ? runs.filter((run) => run.appId !== app.id && !isEnded(run)).length
    : 0;
  const searched = ofApp.filter(
    (run) => (scope === "team" || isMine(run, id)) && matches(run, view.search),
  );
  const groups = groupsOf(searched, view.group as Grouping);

  const mayPause = may(me, "pause", "on");
  const paused = data?.allPaused;
  const nothing =
    !data?.working && !runs.some((run) => run.state === "waiting_to_start");

  const send = async (path: string, what: string) => {
    await outbox.command<CommandAnswer>(path, {}, what);
    list.reload();
  };
  const continueAll = () =>
    send("/commands/continue-all", "Continuing all agents");
  const pauseAll = () => {
    const n = data?.working ?? 0;
    // A name of a role that starts a sentence does not start this one.
    const who = whoCan(me.access, "pause", "on").replace(/^(The|A|An) /, (a) =>
      a.toLowerCase(),
    );
    const stop = `${count(n, "agent")} ${n === 1 ? "stops" : "stop"} now and the work is saved`;
    const first = n === 0 ? "No agent works now" : stop;
    ask({
      title: "Pause all agents?",
      text: me.alone
        ? `${first}. Nothing new starts until you continue.`
        : `${first}${n > 0 ? ", also on the computers of other people" : ""}. Nothing new starts until ${who} continues.`,
      confirmLabel: "Pause all",
      run: async () => {
        await send("/commands/pause-all", "Pausing all agents");
        done("All agents are paused.", continueAll);
      },
    });
  };

  const open = new URLSearchParams(address.split("?", 2)[1] ?? "").get("run");
  const opener = useRef<HTMLElement | null>(null);
  const rows = useRef<HTMLDivElement>(null);
  const choose = (jobId: string | undefined) => {
    const next = new URLSearchParams(location.search);
    if (jobId) next.set("run", jobId);
    else next.delete("run");
    const text = next.toString();
    // Back leaves the page, and does not step through the runs.
    go(`${location.pathname}${text && `?${text}`}`, true);
  };
  const close = () => {
    const before = opener.current?.isConnected
      ? opener.current
      : rows.current?.querySelector<HTMLElement>('[data-row][tabindex="0"]');
    before?.focus();
    choose(undefined);
  };

  const rowOf = (run: RunRow): RowListRow => {
    const agent = agentOf(run);
    const name = runName(run, technical);
    const computer = me.alone ? undefined : whose(run, id, persons);
    const tool = run.provider && [
      providerName(run.provider),
      run.model && modelName(run.model, technical),
    ];
    const costs = may(me, "costs", "view") && run.state !== "waiting_to_start";
    return {
      id: run.jobId,
      title: name,
      lead: (
        <Mark
          size="large"
          text={agent.letters}
          colour={agent.colour}
          name={
            run.part && !agent.name.endsWith("builder")
              ? `${agent.name} · ${partName(run.part, technical)}`
              : agent.name
          }
        />
      ),
      aside: [`${run.number} · ${run.title}`, scope === "team" && computer]
        .filter(Boolean)
        .join(" · "),
      status: statusOf(run, id, persons, now, technical),
      marked: needsAttention(run),
      cells: [
        <span key="where">
          {tool && (
            <span className={styles.line}>
              {tool.filter(Boolean).join(" · ")}
            </span>
          )}
          {computer && <span className={styles.below}>{computer}</span>}
        </span>,
        <span key="time" className={styles.mono}>
          <span className={styles.line}>{timeOf(run, now)}</span>
          {costs && <Cost run={run} />}
        </span>,
      ],
    };
  };

  const loading = list.loading || people.loading;
  const tickets = pageAt("/tickets")?.page;
  const reload = () => {
    list.reload();
    people.reload();
  };

  return (
    <div className={styles.page}>
      <ListHead
        title="Running"
        {...(data && !loading && { count: countLine(ofApp, elsewhere) })}
        search={{
          label: "Search runs",
          value: view.search,
          onValueChange: view.setSearch,
        }}
        view={<ViewOptions view={view} />}
        scope={{ value: scope, onChange: setScope }}
        actions={
          <>
            {mayPause &&
              (paused ? (
                <Button
                  variant="main"
                  busy={continuing.busy}
                  onClick={() =>
                    continuing.run(async () => {
                      await continueAll();
                      done("All agents go on from their last checkpoint.");
                    })
                  }
                >
                  Continue all
                </Button>
              ) : (
                <Button
                  disabled={!data || nothing}
                  {...(data && nothing && { title: "No agent is working" })}
                  onClick={pauseAll}
                >
                  Pause all
                </Button>
              ))}
            {data?.apps && <Capacity list={data} app={app} apps={apps} />}
          </>
        }
      />
      <div className={styles.split}>
        <div className={styles.body}>
          {paused && (
            <p className={styles.paused}>
              {paused.personId === id
                ? "You"
                : (persons.find((p) => p.id === paused.personId)?.name ??
                  "Someone")}{" "}
              paused all agents at {clock(paused.at, now)}. Nothing new starts
              until they are continued.
            </p>
          )}
          {[...new Set(ofApp.filter(toStart).map((run) => run.appId))].map(
            (appId) => (
              <WaitsForYes
                key={appId}
                appId={appId}
                {...(!app && {
                  name: apps.find((one) => one.id === appId)?.name,
                })}
                onYes={list.reload}
              />
            ),
          )}
          {continuing.refused && (
            <p role="alert" className={styles.refused}>
              {continuing.refused}
            </p>
          )}
          <ListState
            loading={loading}
            error={
              list.error ?? (list.old ? "The newest did not come." : undefined)
            }
            onRetry={reload}
            total={data && !loading ? ofApp.length : undefined}
            empty={{
              title:
                app && elsewhere > 0
                  ? `Nothing runs in ${app.name}.`
                  : "Nothing is running right now.",
              text:
                app && elsewhere > 0
                  ? elsewhereText(elsewhere)
                  : "Tickets that are ready can be started from Tickets.",
              action: !elsewhere && tickets && sees(me, tickets) && (
                <Button onClick={() => go("/tickets")}>Open Tickets</Button>
              ),
            }}
            offline={!online}
          >
            {/* Notes which row was pressed, so that closing goes back to it. */}
            <div
              ref={rows}
              className={styles.list}
              onClickCapture={(event) => {
                const row = (event.target as Element).closest("[data-row]");
                if (row) opener.current = row as HTMLElement;
              }}
            >
              {view.search && !searched.length ? (
                <PageState
                  kind="no_match"
                  title={`No run matches “${view.search}”`}
                  text="Search looks at tasks, tickets and agents that run now or ran in the last hour."
                  action={
                    <Button onClick={() => view.setSearch("")}>
                      Clear search
                    </Button>
                  }
                />
              ) : (
                <RowList
                  label="Runs"
                  columns={open ? narrow : columns}
                  current={open ?? undefined}
                  empty="None of these runs is yours."
                  onOpen={choose}
                  groups={groups.map(({ runs, ...group }) => ({
                    ...group,
                    rows: runs.map(rowOf),
                  }))}
                />
              )}
            </div>
          </ListState>
        </div>
        {open && (
          <RunPanel
            key={open}
            jobId={open}
            people={persons}
            allPaused={paused}
            onClose={close}
            onChanged={list.reload}
          />
        )}
      </div>
    </div>
  );
}

const toStart = (run: RunRow) => run.state === "waiting_to_start";

function Cost({ run }: { run: RunRow }) {
  if (run.usd !== undefined) {
    return (
      <span
        className={styles.below}
        title={run.priceNotKnown ? someNotKnown : undefined}
      >
        {spent(run.usd)}
        {run.priceNotKnown && (
          <span className={styles.spoken}>. {someNotKnown}</span>
        )}
      </span>
    );
  }
  if (!run.priceNotKnown) return null;
  return (
    <span className={styles.below}>
      price not known
      {run.tokens > 0 && (
        <span className={styles.line}>
          {run.tokens.toLocaleString("en-US")} tokens
        </span>
      )}
    </span>
  );
}
