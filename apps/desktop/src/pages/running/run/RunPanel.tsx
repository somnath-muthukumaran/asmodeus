// One run, beside the list: what it does, what it did, and the buttons for it.
import {
  type AllPaused,
  type Inbox,
  may,
  type PersonShort,
  type RunDetail,
} from "@asmodeus/contracts";
import {
  BesideBlock,
  BesideRow,
  Button,
  IconButton,
  LinkButton,
  PageState,
  Status,
} from "@asmodeus/ui";
import { useEffect, useRef, useState } from "react";
import { pageAt, sees } from "../../../app/pages.ts";
import { whoCan } from "../../../app/words.ts";
import { useLoaded, useSession } from "../../../lib/session.ts";
import { useParts } from "../../../parts/context.ts";
import { Decision } from "../../../parts/decision/Decision.tsx";
import { WaitsForYes } from "../../../parts/first-work/FirstWork.tsx";
import { since } from "../../../parts/takeover/words.ts";
import { useTechnical } from "../../../parts/technical.tsx";
import { runName } from "../../tickets/ticket/words.ts";
import { count, someNotKnown, spent } from "../../tickets/words.ts";
import {
  clock,
  doingText,
  firstName,
  isEnded,
  modelName,
  providerName,
  whose,
} from "../rows.ts";
import { AskOwner } from "./AskOwner.tsx";
import { Controls } from "./Controls.tsx";
import { Message, whyNoMessage } from "./Message.tsx";
import styles from "./RunPanel.module.css";
import { useFresh } from "./useFresh.ts";
import { badge, changedFiles, checkpointLine } from "./words.ts";

type Props = {
  jobId: string;
  people: PersonShort[];
  allPaused: AllPaused | undefined;
  onClose: () => void;
  /** After something was done here. */
  onChanged: () => void;
};

export function RunPanel(props: Props) {
  const { jobId, onClose } = props;
  const { connection } = useSession();
  const detail = useLoaded<RunDetail>(`/runs/${jobId}`, [
    "job",
    "stage_run",
    "decision",
    "ticket",
    "task",
    "idea",
    "organisation",
    "cost_line",
  ]);
  const online = connection.state === "online";
  useFresh(online && detail.data?.run.state === "working", detail.reload);
  const panel = useRef<HTMLElement>(null);
  useEffect(() => panel.current?.focus(), []);

  const closing = useRef(onClose);
  closing.current = onClose;
  useEffect(() => {
    const pressed = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      const from = event.target as Element;
      if (from.closest?.("input, textarea, [role=dialog], [role=alertdialog]"))
        return;
      event.preventDefault();
      closing.current();
    };
    addEventListener("keydown", pressed);
    return () => removeEventListener("keydown", pressed);
  }, []);

  return (
    <aside
      ref={panel}
      className={styles.panel}
      aria-label="Live run"
      tabIndex={-1}
    >
      <div className={styles.close}>
        <IconButton
          icon="close"
          label="Hide the run panel"
          title="Hide the run panel (Esc)"
          onClick={onClose}
        />
      </div>
      {(!online || detail.old) && (
        <PageState
          kind="offline"
          {...(online && { title: "Not up to date" })}
          text="You see what was loaded last."
        />
      )}
      {detail.data ? (
        <Run {...props} detail={detail.data} reload={detail.reload} />
      ) : detail.error ? (
        <PageState
          kind="error"
          title="This run cannot be shown"
          text={detail.error}
          action={<Button onClick={detail.reload}>Try again</Button>}
        />
      ) : (
        <PageState kind="loading" />
      )}
    </aside>
  );
}

function Run({
  detail,
  people,
  allPaused,
  reload,
  onChanged,
}: Props & { detail: RunDetail; reload: () => void }) {
  const { me, go } = useParts();
  const [technical] = useTechnical();
  const inbox = useLoaded<Inbox>("/inbox", ["decision", "ticket"]);
  const { run, told } = detail;
  const id = me.person.id;
  const now = new Date();
  const name = runName(run, technical);
  const ended = isEnded(run);
  const changed = () => {
    reload();
    onChanged();
  };

  // The card stays while its answer can still be taken back.
  const [cardId, setCardId] = useState(run.decisionId);
  if (run.decisionId && run.decisionId !== cardId) setCardId(run.decisionId);
  const card = inbox.data?.cards.find((c) => c.decision.id === cardId);

  const computer = me.alone ? undefined : whose(run, id, people);
  const tool =
    run.provider &&
    [providerName(run.provider), run.model && modelName(run.model, technical)]
      .filter(Boolean)
      .join(" · ");
  const holder = run.byHand?.personId ?? run.personId;
  const other = !me.alone && holder && holder !== id ? holder : undefined;
  const far =
    !me.alone && run.personId && run.personId !== id
      ? firstName(people, run.personId)
      : undefined;
  const item = run.itemKind === "idea" ? "ideas" : "tickets";
  const path = `/${item}/${run.number}`;
  const page = pageAt(path)?.page;
  const seen = !!page && sees(me, page);
  const word = run.itemKind === "idea" ? "idea" : "ticket";

  const byMe = run.byHand?.personId === id;
  const withWho =
    run.state === "with_person" && run.byHand
      ? byMe
        ? "You have this task"
        : `${firstName(people, run.byHand.personId)} has this task`
      : undefined;
  const minutes = run.byHand && since(run.byHand.since, now).trim();

  const canCancel = may(me, "cancel", "on");
  const viewOnly = !run.maySteer && !canCancel && !ended;
  const stoppers = whoCan(me.access, "cancel", "on").replace(
    /^(The|A|An) /,
    (a) => a.toLowerCase(),
  );
  const note =
    !far || ended
      ? undefined
      : run.maySteer
        ? `Runs on ${far}'s computer with ${far}'s account. You can ${canCancel ? "pause or stop" : "pause"} it. Only ${far} can take it over.`
        : `Runs on ${far}'s computer with ${far}'s account. Only ${far}, ${stoppers} can stop it.`;

  const files = changedFiles(detail);
  const startsAgain = run.state === "stopped" && !!run.taskId && run.maySteer;
  const nobody = run.maySteer && whyNoMessage(run, startsAgain);
  const costs = may(me, "costs", "view");
  const cost = !costs
    ? undefined
    : run.usd !== undefined
      ? `${spent(run.usd)}${ended ? "" : " so far"}`
      : run.priceNotKnown
        ? "price not known"
        : undefined;
  const commit = detail.checkpoints.at(-1)?.commit;

  return (
    <>
      <header className={styles.head}>
        <p className={styles.state}>
          <Status {...badge(run, id)} />
          {technical && run.taskNumber && (
            <span className={styles.mono}>{run.taskNumber}</span>
          )}
        </p>
        <h2 className={styles.title}>{name}</h2>
        <p className={styles.quiet}>
          {seen ? (
            <LinkButton onClick={() => go(path)}>
              {run.number} · {run.title}
            </LinkButton>
          ) : (
            `${run.number} · ${run.title}`
          )}
          {[tool, computer].filter(Boolean).map((part) => ` · ${part}`)}
        </p>
        <Controls
          run={run}
          name={name}
          checkpoint={detail.checkpoints.at(-1)?.number}
          allPaused={allPaused}
          far={far}
          reload={changed}
        />
        {note && <p className={styles.quiet}>{note}</p>}
        {viewOnly && !note && (
          <PageState
            kind="view_only"
            text="You can see this run, not steer it."
          />
        )}
        {!run.maySteer && !ended && other && (
          <AskOwner run={run} name={name} who={firstName(people, other)} />
        )}
      </header>

      <div className={styles.body}>
        {card && (
          <section aria-label="Decision" className={styles.card}>
            <LinkButton
              className={styles.inbox}
              onClick={() =>
                go(`/inbox?item=${encodeURIComponent(card.item.id)}`)
              }
            >
              Open in Inbox
            </LinkButton>
            <Decision card={card} now={now.getTime()} />
          </section>
        )}
        {!card && run.because && run.state !== "working" && (
          <p className={styles.why}>{run.because}</p>
        )}
        {run.state === "waiting_to_start" && (
          <WaitsForYes appId={run.appId} onYes={changed} />
        )}
        {withWho && (
          <p className={styles.why}>
            {withWho}.{" "}
            {minutes ? `${minutes.replace(/^f/, "F")}. ` : "Since just now. "}
            The agent waits
            {byMe ? " until you hand it back." : " until it is handed back."}
          </p>
        )}

        <BesideBlock heading="Checkpoints">
          <BesideRow
            title={checkpointLine(detail)}
            {...(technical &&
              commit && {
                end: <span className={styles.mono}>{commit.slice(0, 7)}</span>,
              })}
          />
        </BesideBlock>
        <BesideBlock
          heading="Activity"
          foot={
            <Button
              onClick={() => go(`/running/${encodeURIComponent(run.jobId)}`)}
            >
              Open the full log
            </Button>
          }
        >
          {detail.moments.map((moment, index) => (
            <BesideRow
              key={index}
              start={
                <span className={styles.time}>{clock(moment.at, now)}</span>
              }
              title={moment.text}
            />
          ))}
          <BesideRow
            start={<span className={styles.time}>now</span>}
            title={
              <strong>
                {run.state === "working"
                  ? doingText(run.doing ?? "Working", technical)
                  : badge(run, id).word}
              </strong>
            }
          />
        </BesideBlock>

        {files > 0 && (
          <BesideBlock heading="What it changed">
            <BesideRow
              card
              title={`${count(files, "file")}${ended ? "" : " so far"}`}
              {...(seen &&
                run.itemKind === "ticket" && {
                  end: (
                    <Button onClick={() => go(`${path}?tab=changes`)}>
                      See the changes
                    </Button>
                  ),
                })}
            />
          </BesideBlock>
        )}
        {told.length > 0 && (
          <BesideBlock heading="What it was told">
            <BesideRow
              card
              title={`${count(told.length, "entry", "entries")} from Knowledge and the ${word}`}
              {...(seen && {
                end: (
                  <Button onClick={() => go(path)}>
                    Open the {run.taskId ? "task" : word}
                  </Button>
                ),
              })}
            />
          </BesideBlock>
        )}

        {(run.tokens > 0 || cost) && (
          <p className={styles.spend}>
            <span>
              {run.tokens > 0 && `${run.tokens.toLocaleString("en-US")} tokens`}
            </span>
            {cost && (
              <span title={run.priceNotKnown ? someNotKnown : undefined}>
                {cost}
                {run.usd !== undefined &&
                  run.priceNotKnown &&
                  ", more not known"}
              </span>
            )}
          </p>
        )}
      </div>

      {run.maySteer && run.state === "working" && run.personId && (
        <Message run={run} sent={changed} />
      )}
      {nobody && <p className={styles.nobody}>{nobody}</p>}
    </>
  );
}
