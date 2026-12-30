// The tab "Checks" of a ticket: proof that it does what was asked.
import type { CheckWithProof, Ticket, TicketChecks } from "@asmodeus/contracts";
import {
  Button,
  CheckList,
  EmptyState,
  LinkButton,
  PageState,
  ViewSwitch,
  visible,
} from "@asmodeus/ui";
import { useEffect, useRef, useState } from "react";
import { useLoaded, useSession } from "../../../../lib/session.ts";
import { useParts } from "../../../../parts/context.ts";
import { useTechnical } from "../../../../parts/technical.tsx";
import { later, useRun } from "../../../home/useRun.ts";
import { masking } from "../changes/facts.ts";
import { type Names, nameOf } from "../words.ts";
import { ByHand, outOfDate } from "./ByHand.tsx";
import styles from "./Checks.module.css";
import { Proof } from "./Proof.tsx";
import { Source, sourceName } from "./Source.tsx";
import {
  evidenceWords,
  filters,
  shownState,
  stateWords,
  summaryLine,
  whoByHand,
} from "./words.ts";

export function Checks({ ticket, names }: { ticket: Ticket; names: Names }) {
  const { data, error, loading, old, reload } = useLoaded<TicketChecks>(
    `/tickets/${ticket.id}/checks`,
    ["ticket", "check", "job", "stage_run", "decision"],
  );
  if (error) {
    return (
      <PageState
        kind="error"
        text={error}
        action={<Button onClick={reload}>Try again</Button>}
      />
    );
  }
  if (loading || !data) return <PageState kind="loading" />;
  if (!data.checks.length) {
    const [title, text] = filters[0].empty;
    return <EmptyState title={title} text={text} />;
  }
  return (
    <>
      {old && (
        <PageState
          kind="offline"
          title="Not up to date"
          text="You see what was loaded last."
          action={<Button onClick={reload}>Try again</Button>}
        />
      )}
      <Shown ticket={ticket} names={names} data={data} reload={reload} />
    </>
  );
}

/** The counts of the bar and its legend. */
const counted = [
  "passed",
  "passed_by_hand",
  "running",
  "failing",
  "written",
  "not_written",
] as const;

function Shown({
  ticket,
  names,
  data,
  reload,
}: {
  ticket: Ticket;
  names: Names;
  data: TicketChecks;
  reload: () => void;
}) {
  const { outbox } = useSession();
  const { me } = useParts();
  const [technical] = useTechnical();
  const [filter, setFilter] = useState<string>("all");
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const [hand, setHand] = useState<{ id: string; at: number }>();
  // Where the focus belongs once the answer to a check by hand is shown.
  const [want, setWant] = useState<{
    id: string;
    at: number;
    byHand: boolean;
  }>();
  const root = useRef<HTMLDivElement>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [source, setSource] = useState<string>();
  const action = useRun();
  const [said, setSaid] = useState<{ id: string; text: string }>();

  const states = data.checks.map((one) => shownState(one, data.running));
  const chosen = filters.find((f) => f.value === filter) ?? filters[0];
  const rows = data.checks.filter((_, i) =>
    chosen.has(states[i] as (typeof states)[number]),
  );
  const paths = data.checks.flatMap((one) => [
    ...one.tests,
    ...one.proof.flatMap((p) => p.pictures.map((picture) => picture.name)),
  ]);
  const plain = masking(paths);
  const byHand = data.checks.find((one) => one.check.id === hand?.id);
  const from = data.checks.find((one) => one.check.id === source);

  useEffect(() => {
    if (!want) return;
    const found = data.checks.find((one) => one.check.id === want.id);
    if ((found?.check.state === "passed_by_hand") !== want.byHand) return;
    setWant(undefined);
    // After a closed dialog has given the focus back.
    setTimeout(() => {
      const find = (selector: string) =>
        root.current?.querySelector<HTMLElement>(selector);
      // The button that took its place, or else the row that is now there.
      const here = find(`[data-hand="${want.id}"]`);
      const toggles = root.current?.querySelectorAll<HTMLElement>(
        "button[aria-expanded]",
      );
      const next = toggles?.[Math.min(want.at, toggles.length - 1)];
      (here ?? next ?? find('[role="radio"][aria-checked="true"]'))?.focus();
    });
  }, [want, data]);

  const command = (
    id: string,
    path: string,
    body: Record<string, unknown>,
    what: string,
    done?: () => void,
  ) => {
    setSaid(undefined);
    action.run(async () => {
      try {
        await outbox.command(path, body, what);
        done?.();
      } catch (reason) {
        if (!outOfDate(reason)) throw reason;
        setSaid({
          id,
          text: "The code has changed since you looked. Look at it again.",
        });
      }
      reload();
    });
  };

  const testWords = (one: CheckWithProof) => {
    if (one.tests.length) {
      return technical ? (
        <span className={styles.mono}>{visible(one.tests.join(", "))}</span>
      ) : (
        "It has a test"
      );
    }
    const why = one.whyNoTest;
    if (!why) return "Not written yet";
    return technical ? visible(why) : plain(why);
  };

  const actions = (one: CheckWithProof) => {
    const { check } = one;
    const at = rows.indexOf(one);
    const tested = one.tests.length > 0;
    const passedByHand = check.state === "passed_by_hand";
    return (
      <>
        {tested && (data.mayRunAgain || data.running) && (
          <p className={styles.quiet}>
            Run again runs the tests of the whole ticket. It costs nothing, and
            an open Try and accept waits meanwhile.
          </p>
        )}
        <div className={styles.buttons}>
          {tested && (data.mayRunAgain || data.running) && (
            // It stays while the tests run, so that the focus stays on it.
            <Button
              busy={data.running || action.busy}
              onClick={() =>
                command(
                  check.id,
                  "/commands/run-checks",
                  { ticketId: ticket.id, commits: data.commits },
                  `Running the tests of ${ticket.number} again`,
                )
              }
            >
              Run again
            </Button>
          )}
          {data.mayCheckByHand &&
            (passedByHand ? (
              <Button
                data-hand={check.id}
                busy={action.busy}
                onClick={() =>
                  command(
                    check.id,
                    "/commands/take-back",
                    { checkId: check.id },
                    `Taking back ${check.number}`,
                    () => setWant({ id: check.id, at, byHand: false }),
                  )
                }
              >
                Take it back
              </Button>
            ) : (
              <Button
                data-hand={check.id}
                onClick={() => setHand({ id: check.id, at })}
              >
                Check it by hand
              </Button>
            ))}
        </div>
        {tested && !data.mayRunAgain && !data.running && data.whyNotAgain && (
          <p className={styles.quiet}>{data.whyNotAgain}</p>
        )}
        {!data.mayCheckByHand && (
          <p className={styles.quiet}>
            {data.whyNotByHand ?? whoByHand(data.byHandRoles, me.alone)}
          </p>
        )}
        {said?.id === check.id && <p role="alert">{said.text}</p>}
        {action.refused && <p role="alert">{action.refused}</p>}
        {action.waits && <p role="status">{later}</p>}
      </>
    );
  };

  const amounts = counted.map((state) => ({
    state,
    n: states.filter((s) => s === state).length,
  }));

  return (
    <div className={styles.checks} ref={root}>
      <div className={styles.top}>
        <div className={styles.sum}>
          <h2 className={styles.head}>{summaryLine(states)}</h2>
          <div className={styles.bar} aria-hidden="true">
            {amounts.map(({ state, n }) => (
              <span key={state} data-state={state} style={{ flexGrow: n }} />
            ))}
          </div>
          <ul className={styles.legend}>
            {amounts
              // The rare ones are named only when there are any.
              .filter(
                ({ state, n }) =>
                  n || !["passed_by_hand", "running"].includes(state),
              )
              .map(({ state, n }) => (
                <li key={state} data-state={state}>
                  {state === "not_written"
                    ? "Not written"
                    : stateWords[state].word}{" "}
                  {n}
                </li>
              ))}
          </ul>
        </div>
        <ViewSwitch
          label="Show"
          value={filter}
          onValueChange={setFilter}
          options={filters.map((f) => ({
            value: f.value,
            label: `${f.label} ${states.filter(f.has).length}`,
          }))}
        />
      </div>
      {rows.length ? (
        <CheckList
          headings={{
            number: "#",
            text: "Criterion",
            cells: ["Test", "Evidence"],
            state: "Status",
          }}
          checks={rows.map((one) => {
            const { check } = one;
            const state = shownState(one, data.running);
            const where = sourceName(one);
            const waits = state === "written" && !data.commits.length;
            return {
              id: check.id,
              number: check.number,
              text: visible(check.text),
              state: waits
                ? { tone: "neutral", word: "Written · waits for code" }
                : stateWords[state],
              source: where && (
                <LinkButton onClick={() => setSource(check.id)}>
                  {where}
                </LinkButton>
              ),
              cells: [testWords(one), evidenceWords(one.proof[0], technical)],
              details: {
                label: "Proof of",
                open: open.has(check.id),
                onToggle: () => {
                  const next = new Set(open);
                  if (!next.delete(check.id)) next.add(check.id);
                  setOpen(next);
                },
                content: (
                  <div className={styles.details}>
                    <Proof
                      one={one}
                      state={state}
                      ticketId={ticket.id}
                      technical={technical}
                      plain={plain}
                      nameOf={(id) => nameOf(names, id)}
                    />
                    {actions(one)}
                  </div>
                ),
              },
            };
          })}
        />
      ) : (
        <EmptyState title={chosen.empty[0]} text={chosen.empty[1]} />
      )}
      {byHand && (
        <ByHand
          key={byHand.check.id}
          one={byHand}
          commits={data.commits}
          note={notes[byHand.check.id] ?? ""}
          onNote={(note) => setNotes({ ...notes, [byHand.check.id]: note })}
          onClose={() => setHand(undefined)}
          onSent={() => {
            if (hand) setWant({ ...hand, byHand: true });
            setHand(undefined);
            setNotes(({ [byHand.check.id]: _, ...rest }) => rest);
            reload();
          }}
          reload={reload}
        />
      )}
      {from?.from && (
        <Source
          one={{ ...from, from: from.from }}
          onClose={() => setSource(undefined)}
        />
      )}
    </div>
  );
}
