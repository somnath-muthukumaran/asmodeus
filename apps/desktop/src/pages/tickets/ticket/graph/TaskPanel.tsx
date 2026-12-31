// One task beside the graph: its agent, what that was told, its runs and files.
import {
  type Agreement,
  type Briefing,
  may,
  type RunRow,
  type Task,
  type Ticket,
} from "@asmodeus/contracts";
import {
  Beside,
  BesideBlock,
  BesideRow,
  Button,
  Fold,
  IconButton,
  PageState,
  Status,
  Written,
} from "@asmodeus/ui";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { useLoaded } from "../../../../lib/session.ts";
import { useParts } from "../../../../parts/context.ts";
import { useTechnical } from "../../../../parts/technical.tsx";
import { Time } from "../../../../parts/time.tsx";
import { modelName, providerName } from "../../../running/rows.ts";
import { count, listed, partName } from "../../words.ts";
import { isOver, type Target } from "../facts.ts";
import { agentName, runState } from "../words.ts";
import { runsOfTask, stateOf, titleOf, whyNot } from "./facts.ts";
import styles from "./Graph.module.css";
import { PlanForm } from "./PlanForm.tsx";

/** Takes the focus when it opens, and gives it back. Escape closes it. */
function Panel({
  label,
  start,
  onClose,
  children,
}: {
  label: string;
  start: ReactNode;
  onClose: () => void;
  children: ReactNode;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const closing = useRef(onClose);
  closing.current = onClose;
  useEffect(() => {
    const before = document.activeElement;
    panel.current?.focus();
    return () => {
      if (before instanceof HTMLElement && before.isConnected) before.focus();
    };
  }, []);
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: Escape from anything in it
    <div
      ref={panel}
      className={styles.panel}
      tabIndex={-1}
      onKeyDown={(event) => {
        // A dialog over it has its own Escape.
        if (event.key !== "Escape" || event.defaultPrevented) return;
        if (!event.currentTarget.contains(event.target as Node)) return;
        event.preventDefault();
        closing.current();
      }}
    >
      <Beside label={label}>
        <div className={styles.top}>
          {start}
          <IconButton
            icon="close"
            label="Close"
            title="Close (Esc)"
            onClick={onClose}
          />
        </div>
        {children}
      </Beside>
    </div>
  );
}

export function TaskPanel({
  task,
  tasks,
  ticket,
  runs,
  repository,
  onAsk,
  onFlag,
  onClose,
  reload,
}: {
  task: Task;
  tasks: Task[];
  ticket: Ticket;
  runs: RunRow[];
  repository: string | undefined;
  onAsk: (name: string) => void;
  onFlag: (to: Target) => void;
  onClose: () => void;
  reload: () => void;
}) {
  const { me, go } = useParts();
  const [technical] = useTechnical();
  const [changing, setChanging] = useState(false);
  const name = titleOf(task, technical);
  const own = runsOfTask(runs, task);
  const last = own[0];
  const state = stateOf(task, ticket, runs, tasks, technical);
  const waits = whyNot(task, tasks, technical);
  const out = task.flags.find((flag) => flag.kind === "out_of_date");
  const card = out?.clearedBy.decisionId ?? last?.decisionId;
  const why = out?.reason ?? last?.because;
  const change =
    task.state === "not_started" &&
    !isOver(ticket) &&
    may(me, "tickets", "edit", ticket.ownerId);
  const tool = [
    last?.provider && providerName(last.provider),
    last?.model && modelName(last.model, technical),
  ].filter(Boolean);

  return (
    <Panel
      label="Task"
      onClose={onClose}
      start={
        <Status tone={state.tone} word={waits ? "Not started" : state.word} />
      }
    >
      <BesideBlock
        heading={[
          partName(task.part, technical),
          repository,
          technical && task.number,
        ]
          .filter(Boolean)
          .join(" · ")}
        foot={
          <span className={styles.line}>
            {card && (
              <Button variant="main" onClick={() => onFlag({ card })}>
                Open the decision
              </Button>
            )}
            <Button onClick={() => onAsk(name)}>Ask about it</Button>
            {change && (
              <Button onClick={() => setChanging(true)}>Change the plan</Button>
            )}
          </span>
        }
      >
        <BesideRow
          start={null}
          title={<strong>{name}</strong>}
          {...((why || waits) && { note: `${why ?? waits}` })}
        />
      </BesideBlock>
      <BesideBlock heading="Agent">
        <BesideRow
          title={agentName(last?.stage ?? "build")}
          {...(tool.length > 0 && { note: tool.join(" · ") })}
        />
      </BesideBlock>
      {may(me, "running", "view") && (
        <>
          {last ? (
            <Told key={last.jobId} jobId={last.jobId} />
          ) : (
            <BesideBlock
              heading="What it was told"
              empty="Nothing yet. It is told what it needs when it starts."
            />
          )}
          <BesideBlock
            heading="Runs"
            empty={
              own.length
                ? undefined
                : waits
                  ? "Not started. It starts when the tasks before it finish."
                  : "Not started."
            }
          >
            {own.map((run) => (
              <BesideRow
                key={run.jobId}
                card
                title={runState(run.state)}
                note={<Time at={run.since} />}
                end={
                  <Button
                    onClick={() =>
                      go(`/running/${encodeURIComponent(run.jobId)}`)
                    }
                  >
                    Open the log
                  </Button>
                }
              />
            ))}
          </BesideBlock>
        </>
      )}
      <BesideBlock
        heading="Files it may change"
        empty={task.files.length ? undefined : "The plan names no files."}
        foot={
          own.length > 0 && (
            <Button onClick={() => onFlag({ tab: "changes" })}>
              See the changes
            </Button>
          )
        }
      >
        {technical ? (
          task.files.map((file) => (
            <BesideRow
              key={file}
              title={<span className={styles.mono}>{file}</span>}
            />
          ))
        ) : (
          <BesideRow title={count(task.files.length, "file")} />
        )}
      </BesideBlock>
      {changing && (
        <PlanForm
          task={task}
          tasks={tasks}
          onClose={() => setChanging(false)}
          reload={reload}
        />
      )}
    </Panel>
  );
}

/** What the agent of a run was told, the last time it was given its work. */
function Told({ jobId }: { jobId: string }) {
  const { data, error, reload } = useLoaded<Briefing[]>(
    `/jobs/${encodeURIComponent(jobId)}/briefings`,
    ["job"],
  );
  if (error && !data) {
    return (
      <PageState
        kind="error"
        text={error}
        action={<Button onClick={reload}>Try again</Button>}
      />
    );
  }
  if (!data) return <PageState kind="loading" />;
  const entries = data.at(-1)?.entries ?? [];
  return (
    <BesideBlock
      heading="What it was told"
      empty={entries.length ? undefined : "Nothing was written down."}
    >
      {entries.map((entry) => (
        <li key={entry.key} className={styles.told}>
          <Fold title={entry.title}>
            <Written text={entry.text} />
          </Fold>
        </li>
      ))}
    </BesideBlock>
  );
}

const kinds: Record<Agreement["kind"], string> = {
  openapi: "What one part asks of the other",
  proto: "What one part asks of the other",
  events: "What one part tells the others",
  shared_table: "A table that both parts use",
};

export function AgreementsPanel({
  agreements,
  repositories,
  onClose,
}: {
  agreements: Agreement[];
  repositories: { id: string; name: string }[];
  onClose: () => void;
}) {
  const [technical] = useTechnical();
  const name = (id: string) =>
    repositories.find((r) => r.id === id)?.name ?? "another repository";
  return (
    <Panel
      label="Agreements"
      onClose={onClose}
      start={<Status tone="info" word="Fixed" />}
    >
      <BesideBlock heading="Agreements">
        {agreements.map((one) => (
          <BesideRow
            key={one.id}
            card
            title={one.names?.length ? listed(one.names) : one.file}
            note={
              <>
                {kinds[one.kind]}: {name(one.fromRepositoryId)} and{" "}
                {name(one.toRepositoryId)}
                <br />
                Version {one.version}
                {technical && (
                  <>
                    <br />
                    <span className={styles.mono}>{one.file}</span>
                  </>
                )}
              </>
            }
          />
        ))}
      </BesideBlock>
      <p className={styles.why}>
        All tasks are built to these. An agent that needs another one stops and
        asks.
      </p>
    </Panel>
  );
}
