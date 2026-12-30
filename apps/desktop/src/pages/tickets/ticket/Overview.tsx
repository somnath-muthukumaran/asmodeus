import {
  type AppShort,
  type CheckCount,
  decisionDefaults,
  type InboxCard,
  type Release,
  type RunRow,
  states,
  type Task,
  type Ticket,
  type TicketEntry,
} from "@asmodeus/contracts";
import { Button, Flag, PartProgress } from "@asmodeus/ui";
import { useParts } from "../../../parts/context.ts";
import { TakeOver } from "../../../parts/takeover/TakeOver.tsx";
import { useTechnical } from "../../../parts/technical.tsx";
import { doingText } from "../../running/rows.ts";
import { dayOf, partName } from "../words.ts";
import {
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
  entries: TicketEntry[];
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

      {repositories.all.length > 1 && (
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
