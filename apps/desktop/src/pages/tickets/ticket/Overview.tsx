import {
  type AppShort,
  type CheckCount,
  decisionDefaults,
  type InboxCard,
  type ItemEntry,
  type Release,
  type RunRow,
  states,
  type Task,
  type Ticket,
} from "@asmodeus/contracts";
import { Button, Flag, PartProgress } from "@asmodeus/ui";
import { useParts } from "../../../parts/context.ts";
import { TakeOver } from "../../../parts/takeover/TakeOver.tsx";
import { useTechnical } from "../../../parts/technical.tsx";
import { doingText } from "../../running/rows.ts";
import { count, dayOf, partName } from "../words.ts";
import {
  groupsOf,
  nextOf,
  type Part,
  repositoriesOf,
  summaryOf,
  type Target,
} from "./facts.ts";
import styles from "./Ticket.module.css";
import {
  checksLine,
  type Names,
  runName,
  runState,
  withWhom,
} from "./words.ts";

type Props = {
  ticket: Ticket;
  tickets: Ticket[];
  release: Release | undefined;
  app: AppShort | undefined;
  parts: Part[];
  runs: RunRow[];
  tasks: Task[];
  checks: CheckCount | undefined;
  names: Names;
  /** The open cards that wait for this person. */
  cards: InboxCard[];
  entries: ItemEntry[];
  onFlag: (to: Target) => void;
};

export function Overview(props: Props) {
  const { ticket, release, app, parts, runs, checks } = props;
  const { me, go } = useParts();
  const [technical] = useTechnical();
  const accept =
    app?.decisionRules?.accept?.roles ??
    decisionDefaults.decisions.find((d) => d.key === "accept")?.roles ??
    [];
  const repositories = repositoriesOf(
    ticket,
    runs,
    app?.repositories ?? [],
    props.tasks,
    me.person.unreachable,
  );
  const groups = groupsOf(props.tasks, app?.repositories ?? []);
  const next = nextOf(ticket, { alone: me.alone, accept });
  const rest = runs.filter(
    (run) => !parts.some((part) => part.part === run.part),
  );

  return (
    <div className={styles.overview}>
      <section>
        <h2 className={styles.heading}>Summary</h2>
        <p className={styles.summary}>{summaryOf(ticket, props).join(" ")}</p>
      </section>

      {groups && <Groups {...groups} />}

      {!groups && repositories.all.length > 1 && (
        <section>
          <h2 className={styles.heading}>Where it changes</h2>
          <p className={styles.quiet}>{repositories.merged}</p>
          <ul className={styles.rows}>
            {repositories.all.map((repository) => (
              <li key={repository.repositoryId}>
                <strong>{repository.name}</strong>
                {technical && (
                  <span className={styles.mono}>{repository.branch}</span>
                )}
                <span className={styles.far}>
                  {repository.closed && <Flag tone="warn" word="No access" />}
                  {repository.tasks > 0 && (
                    <span className={styles.quiet}>
                      {repository.done} of {repository.tasks}{" "}
                      {repository.tasks === 1 ? "task" : "tasks"}
                    </span>
                  )}
                  <Flag {...repository.state} />
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section>
        <h2 className={styles.heading}>Parts</h2>
        {!parts.length && <p className={styles.quiet}>No plan yet.</p>}
        <div className={styles.parts}>
          {parts.map((part) => (
            <PartProgress
              key={part.part}
              name={partName(part.part, technical)}
              done={part.done}
              total={part.tasks}
              countText={`${part.done} of ${part.tasks}`}
              state={part.flag}
            >
              {part.waits && <p className={styles.quiet}>{part.waits}</p>}
              {part.runs.map((run) => (
                <Run key={run.jobId} run={run} {...props} />
              ))}
            </PartProgress>
          ))}
        </div>
      </section>

      {rest.length > 0 && (
        <section>
          <h2 className={styles.heading}>Also at work</h2>
          <div className={styles.parts}>
            {rest.map((run) => (
              <div key={run.jobId} className={styles.part}>
                <Run run={run} {...props} />
              </div>
            ))}
          </div>
        </section>
      )}

      <section>
        <h2 className={styles.heading}>Checks</h2>
        {checks?.total ? (
          <p className={styles.line}>
            {checksLine(checks)}
            <Button onClick={() => props.onFlag({ tab: "checks" })}>
              Open Checks
            </Button>
          </p>
        ) : (
          <p className={styles.quiet}>No checks yet.</p>
        )}
      </section>

      {next.length > 0 && (
        <section>
          <h2 className={styles.heading}>What happens next</h2>
          <ol>
            {next.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
        </section>
      )}

      {release && (
        <p className={styles.line}>
          <span className={styles.quiet}>Release</span>
          <Button onClick={() => go(`/releases/${release.number}`)}>
            {release.number} · {release.name}
          </Button>
          <span className={styles.quiet}>
            {release.state === "planned" && release.date
              ? `planned for ${dayOf(release.date, new Date())}`
              : states.release.states[release.state]?.name}
          </span>
        </p>
      )}
    </div>
  );
}

/** How far the same change in many places is. */
function Groups({
  rows,
  files,
  done,
  total,
  trial,
  checked,
}: NonNullable<ReturnType<typeof groupsOf>>) {
  return (
    <section>
      <h2 className={styles.heading}>Where it changes</h2>
      <p>
        {done} of {count(total, "group")} {total === 1 ? "is" : "are"} done
      </p>
      <p className={styles.quiet}>
        {count(files, "file")}, the same change in each.
        {trial > 0 &&
          (checked
            ? ` A trial with ${count(trial, "file")} was checked first, and is the example for all others.`
            : ` A trial with ${count(trial, "file")} is made and checked first, as the example for all others.`)}
      </p>
      <ul className={styles.rows}>
        {rows.map((row) => (
          <li key={row.key}>
            <strong>{row.name}</strong>
            <div className={styles.places}>
              {count(row.files, "file")}
              {row.leftOut.length > 0 && (
                <details>
                  <summary>
                    {row.leftOut.length} of them{" "}
                    {row.leftOut.length === 1
                      ? "is left as it is"
                      : "are left as they are"}
                  </summary>
                  <ul>
                    {row.leftOut.map(({ file, reason }) => (
                      <li key={file}>
                        <span className={styles.mono}>{file}</span> {reason}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </div>
            <span className={styles.far}>
              {row.done < row.total && (
                <progress
                  value={row.done}
                  max={row.total}
                  aria-label={row.name}
                />
              )}
              {row.total === 0 ? (
                <Flag tone="neutral" word="Skipped" />
              ) : row.done === row.total ? (
                <Flag tone="good" word="Done" />
              ) : (
                <Flag
                  tone={row.done ? "info" : "neutral"}
                  word={`${row.done} of ${count(row.total, "group")}`}
                />
              )}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** What one agent does, or why it waits. */
function Run({ run, names, cards, entries, onFlag }: Props & { run: RunRow }) {
  const [technical] = useTechnical();
  const name = runName(run, technical);
  const text =
    run.state === "working"
      ? doingText(run.doing ?? "Working", technical)
      : [
          runState(run.state),
          run.because !== runState(run.state) && run.because,
        ]
          .filter(Boolean)
          .join(": ");
  const card = run.decisionId;
  const mine = cards.some((c) => c.decision.id === card);
  const here = entries.some((e) => e.decision?.id === card);
  return (
    <div className={styles.run}>
      <strong>{name}</strong>
      <span>{run.byHand ? withWhom(names, run.byHand.personId) : text}</span>
      {technical && run.model && (
        <span className={styles.mono}>{run.model}</span>
      )}
      <span className={styles.line}>
        {card && here && (
          <Button
            variant={mine ? "main" : "normal"}
            aria-label={`${mine ? "Decide" : "Open the decision"}: ${name}`}
            onClick={() => onFlag({ card })}
          >
            {mine ? "Decide" : "Open the decision"}
          </Button>
        )}
        <TakeOver run={run} name={name} />
      </span>
    </div>
  );
}
