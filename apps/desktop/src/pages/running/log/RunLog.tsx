// The whole story of one run.
import {
  may,
  type PersonShort,
  type RunDetail,
  type RunList,
} from "@asmodeus/contracts";
import {
  Button,
  Icon,
  LinkButton,
  PageState,
  PickMenu,
  Status,
  Tabs,
} from "@asmodeus/ui";
import { useEffect, useRef, useState } from "react";
import { pageAt, sees } from "../../../app/pages.ts";
import { useLoaded, useSession } from "../../../lib/session.ts";
import { useParts } from "../../../parts/context.ts";
import { useTechnical } from "../../../parts/technical.tsx";
import { runName } from "../../tickets/ticket/words.ts";
import { count, spent } from "../../tickets/words.ts";
import {
  clock,
  duration,
  firstName,
  isEnded,
  modelName,
  providerName,
  whose,
} from "../rows.ts";
import { AskOwner } from "../run/AskOwner.tsx";
import { Controls } from "../run/Controls.tsx";
import { useFresh } from "../run/useFresh.ts";
import { badge } from "../run/words.ts";
import { failureOf, linesOf } from "./lines.ts";
import styles from "./RunLog.module.css";
import { Steps, type View } from "./Steps.tsx";
import { Terminals } from "./Terminals.tsx";
import { useSteps } from "./useSteps.ts";

const events = [
  "job",
  "stage_run",
  "decision",
  "ticket",
  "task",
  "idea",
  "organisation",
  "cost_line",
] as const;

/** The end of a run that broke off and was given up. */
const failedWords = "It broke off too often.";

export function RunLog() {
  const { address, go, back } = useParts();
  const [path = "", query = ""] = address.split("?", 2);
  const latest = decodeURIComponent(path.split("/")[2] ?? "");
  const base = useLoaded<RunDetail>(`/runs/${latest}`, [...events]);
  const asked = new URLSearchParams(query).get("run");
  const earlier = base.data?.earlier ?? [];
  const jobId = asked && earlier.includes(asked) ? asked : latest;
  const leave =
    back?.onClick ?? (() => go(`/running?run=${encodeURIComponent(latest)}`));
  const label = back?.label ?? "Running";

  const onKey = useRef(leave);
  onKey.current = leave;
  useEffect(() => {
    const pressed = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      const from = event.target as Element;
      if (from.closest?.("input, textarea, [role=dialog], [role=alertdialog]"))
        return;
      event.preventDefault();
      onKey.current();
    };
    addEventListener("keydown", pressed);
    return () => removeEventListener("keydown", pressed);
  }, []);

  const runs = [latest, ...earlier];
  const number = runs.length - runs.indexOf(jobId);
  return (
    <Log
      // Another run starts anew.
      key={jobId}
      jobId={jobId}
      back={
        <Button
          variant="quiet"
          aria-label={`Back to ${label}`}
          title={`Back to ${label} (Esc)`}
          onClick={leave}
        >
          <Icon name="chevron" className={styles.left ?? ""} />
          {label}
        </Button>
      }
      picker={
        runs.length > 1 && (
          <PickMenu
            title="Runs"
            trigger={
              <Button>
                Run {number} of {runs.length}
              </Button>
            }
            value={jobId}
            options={runs.map((value, index) => ({
              value,
              label: `Run ${runs.length - index}`,
            }))}
            onPick={(value) =>
              go(
                `${path}${value === latest ? "" : `?run=${encodeURIComponent(value)}`}`,
                true,
              )
            }
          />
        )
      }
    />
  );
}

function Log({
  jobId,
  back,
  picker,
}: {
  jobId: string;
  back: React.ReactNode;
  picker: React.ReactNode;
}) {
  const { me, go } = useParts();
  const { connection } = useSession();
  const [technical] = useTechnical();
  const detail = useLoaded<RunDetail>(`/runs/${jobId}`, [...events]);
  const list = useLoaded<RunList>("/runs", ["job", "organisation"]);
  const people = useLoaded<PersonShort[]>("/people", ["person"]);
  const online = connection.state === "online";
  const run = detail.data?.run;
  const working = run?.state === "working";
  useFresh(online && working, detail.reload);
  const read = useSteps(jobId, working);

  const [view, setView] = useState<View>({
    every: false,
    filter: "all",
    search: "",
    follow: true,
    aim: undefined,
  });
  const change = (next: Partial<View>) =>
    setView((old) => ({ ...old, ...next }));
  const [tab, setTab] = useState("log");

  if (!detail.data || !run) {
    return (
      <div className={styles.page}>
        <div className={styles.head}>{back}</div>
        {detail.error ? (
          <PageState
            kind="error"
            title="This log cannot be shown"
            text={detail.error}
            action={<Button onClick={detail.reload}>Try again</Button>}
          />
        ) : (
          <PageState kind="loading" />
        )}
      </div>
    );
  }

  const { checkpoints, moments, startedAt } = detail.data;
  const id = me.person.id;
  const now = new Date();
  const name = runName(run, technical);
  const ended = isEnded(run);
  const names = people.data ?? [];
  const holder = run.byHand?.personId ?? run.personId;
  const other = !me.alone && holder && holder !== id ? holder : undefined;
  const far =
    !me.alone && run.personId && run.personId !== id
      ? firstName(names, run.personId)
      : undefined;
  const viewOnly = !run.maySteer && !may(me, "cancel", "on") && !ended;
  const item = run.itemKind === "idea" ? "ideas" : "tickets";
  const itemPath = `/${item}/${run.number}`;
  const page = pageAt(itemPath)?.page;
  const seen = !!page && sees(me, page);
  const tool =
    run.provider &&
    [providerName(run.provider), run.model && modelName(run.model, technical)]
      .filter(Boolean)
      .join(" · ");
  const computer = me.alone ? undefined : whose(run, id, names);
  const over = moments.find((one) => one.kind === "ended")?.at;
  const until = over ?? (ended ? run.since : undefined);
  const started =
    startedAt &&
    `Started ${clock(startedAt, now)} · ${duration(startedAt, until ? new Date(until) : now)}`;
  const cost = !may(me, "costs", "view")
    ? undefined
    : run.usd !== undefined
      ? `${spent(run.usd)}${ended ? "" : " so far"}`
      : run.priceNotKnown
        ? "price not known"
        : undefined;
  const tokens =
    technical && run.tokens > 0
      ? `${run.tokens.toLocaleString("en-US")} tokens`
      : undefined;

  const failed = run.state === "stopped" && run.because === failedWords;
  const why =
    run.state === "stuck"
      ? "Why it is stuck"
      : failed
        ? "Why it failed"
        : run.state === "waiting"
          ? "Why it is waiting"
          : undefined;
  const failure =
    run.state === "stuck" || failed
      ? failureOf(read.steps, moments)
      : undefined;

  /** To a line, in the view that has it. */
  const jump = (key: string, every: boolean) => {
    setTab("log");
    change({
      every,
      filter: "all",
      search: "",
      follow: false,
      aim: { key },
    });
  };
  const toCheckpoint = (index: number) => {
    const line = linesOf({
      moments,
      checkpoints,
      steps: read.steps,
      gaps: read.gaps,
      every: view.every,
      technical,
    }).find((one) => one.point === index);
    if (line) jump(line.key, view.every);
  };

  const steps = (
    <Steps
      detail={detail.data}
      {...read}
      technical={technical}
      changes={
        seen && run.itemKind === "ticket"
          ? (file) =>
              go(`${itemPath}?tab=changes&file=${encodeURIComponent(file)}`)
          : undefined
      }
      view={view}
      change={change}
    />
  );

  return (
    <div className={styles.page}>
      <header className={styles.head}>
        <div className={styles.top}>
          {back}
          <h1 className={styles.title} tabIndex={-1}>
            {name}
          </h1>
          <Status {...badge(run, id)} />
          {picker}
          <div className={styles.buttons}>
            <Controls
              run={run}
              name={name}
              checkpoint={checkpoints.at(-1)?.number}
              allPaused={list.data?.allPaused}
              far={far}
              reload={detail.reload}
            />
          </div>
        </div>
        <p className={styles.facts}>
          <span>
            {seen ? (
              <LinkButton onClick={() => go(itemPath)}>
                {run.number} · {run.title}
              </LinkButton>
            ) : (
              `${run.number} · ${run.title}`
            )}
          </span>
          {[
            technical && run.taskNumber,
            tool,
            computer,
            started,
            cost,
            tokens,
          ].map((part) => part && <span key={part}>{part}</span>)}
        </p>
        {(!online || detail.old || (read.loaded && read.error)) && (
          <PageState
            kind="offline"
            {...(online && { title: "Not up to date" })}
            text="You see what was loaded last."
          />
        )}
        {viewOnly && (
          <PageState
            kind="view_only"
            text="You can see this run, not steer it."
          />
        )}
        {!run.maySteer && !ended && other && (
          <AskOwner run={run} name={name} who={firstName(names, other)} />
        )}
      </header>

      {why && run.because && (
        <section className={styles.why} aria-label={why}>
          <p>
            <strong>{why}</strong>
            <br />
            {run.because}
          </p>
          {failure && (
            <Button onClick={() => jump(failure.key, failure.every)}>
              Go to the failure
            </Button>
          )}
          {run.decisionId && (
            <Button
              variant="main"
              onClick={() =>
                go(`/inbox?item=${encodeURIComponent(run.itemId)}`)
              }
            >
              Answer it
            </Button>
          )}
        </section>
      )}

      <div className={styles.body}>
        {checkpoints.length > 0 && (
          <nav className={styles.points} aria-label="Checkpoints">
            <h2 className={styles.heading}>Checkpoints</h2>
            {checkpoints.map((one, index) => (
              <button
                key={one.id}
                type="button"
                className={styles.point}
                onClick={() => toCheckpoint(index)}
              >
                <span>Checkpoint {one.number}</span>
                <span className={styles.when}>{clock(one.at, now)}</span>
                <span className={styles.what}>
                  {count(one.files.length, "file")} changed
                </span>
              </button>
            ))}
          </nav>
        )}
        <div className={styles.main}>
          {technical ? (
            <Tabs
              label="Log or terminals"
              value={tab}
              onValueChange={setTab}
              beside={null}
              tabs={[
                { value: "log", label: "Log", content: steps },
                {
                  value: "terminals",
                  label: "Terminals",
                  content: <Terminals run={run} steps={read.steps} />,
                },
              ]}
            />
          ) : (
            steps
          )}
        </div>
      </div>
    </div>
  );
}
