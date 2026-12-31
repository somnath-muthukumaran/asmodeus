// The plan of a ticket as a picture: what was agreed and its parts, then the
// tasks of one part.
import type {
  Agreement,
  RunRow,
  Task,
  Ticket,
  TicketProgress,
} from "@asmodeus/contracts";
import {
  Button,
  EmptyState,
  LinkButton,
  PageState,
  WorkGraph,
} from "@asmodeus/ui";
import { useTechnical } from "../../../../parts/technical.tsx";
import { count, partName } from "../../words.ts";
import { isPaused, liveRuns, type Part, type Target } from "../facts.ts";
import { boxOf, linesOf, planOf, stateOf, stepsOf } from "./facts.ts";
import styles from "./Graph.module.css";

/** The id of the box for what was agreed. */
export const agreed = "agreements";

export type Shown = { part?: string | undefined; open?: string | undefined };

export function Graph({
  ticket,
  tasks,
  loading,
  error,
  onRetry,
  agreements,
  parts,
  runs,
  repositories,
  shown,
  onShow,
  onFlag,
}: {
  ticket: Ticket;
  tasks: Task[];
  loading: boolean;
  error: string | undefined;
  onRetry: () => void;
  agreements: Agreement[];
  parts: (Part & TicketProgress["parts"][number])[];
  runs: RunRow[];
  repositories: { id: string; name: string }[];
  shown: Shown;
  onShow: (next: Shown) => void;
  onFlag: (to: Target) => void;
}) {
  const [technical] = useTechnical();
  const plan = planOf(ticket, tasks);
  if (error && !tasks.length) {
    return (
      <PageState
        kind="error"
        text={error}
        action={<Button onClick={onRetry}>Try again</Button>}
      />
    );
  }
  if (loading && !tasks.length) return <PageState kind="loading" />;
  if (!plan.length) return <NoPlan ticket={ticket} runs={runs} />;

  const old = plan.filter((t) => t.flags.some((f) => f.kind === "out_of_date"));
  const card = old
    .flatMap((t) => t.flags)
    .find((f) => f.kind === "out_of_date" && f.clearedBy.decisionId)
    ?.clearedBy.decisionId;
  const notice = old.length > 0 && (
    <p className={styles.notice}>
      <span>
        {count(old.length, "task is", "tasks are")} out of date, because the
        requirements changed.
      </span>
      {card && (
        <LinkButton onClick={() => onFlag({ card })}>
          Redo or keep them
        </LinkButton>
      )}
    </p>
  );

  const own = plan.filter((task) => task.part === shown.part);
  if (own.length) {
    const name = partName(shown.part ?? "", technical);
    const steps = stepsOf(own);
    const where = [...new Set(own.map((task) => task.repositoryId))].flatMap(
      (id) => repositories.find((r) => r.id === id)?.name ?? [],
    );
    return (
      <div className={styles.graph}>
        <div className={styles.head}>
          <Button onClick={() => onShow({})}>Back to all parts</Button>
          <h2 className={styles.title}>{name} graph</h2>
          <span className={styles.quiet}>
            {own.filter((task) => task.state === "done").length} of{" "}
            {count(own.length, "task")} done
            {where.length > 0 && ` · in ${where.join(", ")}`}
          </span>
        </div>
        {notice}
        <WorkGraph
          label={`Tasks of ${name}`}
          columns={steps.map((step, i) => ({
            title: `Step ${i + 1}`,
            boxes: step.map((task) =>
              boxOf(
                task,
                stateOf(task, ticket, runs, plan, technical),
                technical,
              ),
            ),
          }))}
          lines={linesOf(own)}
          current={shown.open}
          onSelect={(open) => onShow({ part: shown.part, open })}
        />
        <p className={styles.quiet}>
          Boxes in one column can be done at the same time. Tasks that change
          the same file always wait for each other. Press one to see what its
          agent was told.
        </p>
      </div>
    );
  }

  const known = parts.filter((p) => plan.some((t) => t.part === p.part));
  return (
    <div className={styles.graph}>
      <div className={styles.head}>
        <h2 className={styles.title}>Work graph</h2>
        <span className={styles.quiet}>
          {count(known.length, "part")}
          {agreements.length > 0 &&
            `, built to ${count(agreements.length, "fixed agreement")}`}
        </span>
      </div>
      {notice}
      <WorkGraph
        label="Parts of the ticket"
        columns={[
          ...(agreements.length
            ? [
                {
                  boxes: [
                    {
                      id: agreed,
                      name: "Agreements",
                      note: `${agreements.length} fixed`,
                      tone: "info" as const,
                      base: true,
                    },
                  ],
                },
              ]
            : []),
          {
            boxes: known.map((part) => ({
              id: part.part,
              name: partName(part.part, technical),
              note: `${part.done} of ${count(part.tasks, "task")} · ${part.flag.word.toLowerCase()}`,
              tone: part.flag.tone,
              working: part.state === "working" && part.flag.tone === "good",
              idle: part.state === "not_started",
            })),
          },
        ]}
        lines={known.map((part) => ({
          from: agreed,
          to: part.part,
          bad: part.state === "stuck",
        }))}
        current={shown.open}
        onSelect={(id) =>
          onShow(id === agreed ? { open: agreed } : { part: id })
        }
      />
      <p className={styles.quiet}>
        {agreements.length > 0 &&
          "The agreements on the left say how the parts fit together. "}
        Parts work at the same time where they can. Press one to see its tasks.
      </p>
    </div>
  );
}

function NoPlan({ ticket, runs }: { ticket: Ticket; runs: RunRow[] }) {
  const [title, text] =
    ticket.state === "cancelled"
      ? ["This ticket was cancelled", "It was cancelled before it had a plan."]
      : ticket.state === "waiting_for_screens"
        ? [
            "This ticket waits for its screens",
            "Its tasks are planned when the screens are signed.",
          ]
        : isPaused(ticket)
          ? ["This ticket is paused", "It has no plan yet."]
          : liveRuns(runs).some((run) => run.stage === "plan")
            ? [
                "The plan is being made",
                "The Planner splits the ticket into tasks now.",
              ]
            : [
                "No plan yet",
                "The Planner splits the ticket into tasks when the work starts.",
              ];
  return (
    <div className={styles.graph}>
      <EmptyState title={title ?? ""} {...(text && { text })} />
    </div>
  );
}
