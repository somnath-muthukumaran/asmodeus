// Messages, events and decisions in time order, and the box to write in.
import type { InboxCard, ItemEntry, RunRow } from "@asmodeus/contracts";
import {
  Button,
  Icon,
  Message,
  MessageBox,
  NotSaved,
  PickMenu,
  TalkEvent,
  Written,
} from "@asmodeus/ui";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useDraft } from "../../../lib/drafts.ts";
import { useSession } from "../../../lib/session.ts";
import { plain } from "../../../parts/asking.tsx";
import { useParts } from "../../../parts/context.ts";
import { Decision } from "../../../parts/decision/Decision.tsx";
import {
  sayYesFirst,
  useFirstWork,
} from "../../../parts/first-work/FirstWork.tsx";
import { useTechnical } from "../../../parts/technical.tsx";
import { when } from "../../../parts/time.tsx";
import { later } from "../../home/useRun.ts";
import { partName } from "../words.ts";
import { AtWork, Worked } from "./AtWork.tsx";
import styles from "./Ticket.module.css";
import { agentName, eventText, type Names, nameOf } from "./words.ts";

/** The idea or the ticket that it is about. */
export type Talked = {
  kind: "idea" | "ticket";
  id: string;
  number: string;
  title: string;
  appId: string;
  ownerId: string;
};

type Props = {
  item: Talked;
  entries: ItemEntry[];
  cards: InboxCard[];
  names: Names;
  maySteer: boolean;
  /** The agents that work on it now. */
  working: RunRow[];
  /** Set while an agent works on it, for who may steer it. */
  onStop: (() => void) | undefined;
  aim: { card: string } | undefined;
  reload: () => void;
};

/** Pixels from the end that still count as being there. */
const near = 40;

export function Conversation(props: Props) {
  const { entries, working, names, aim } = props;
  const box = useRef<HTMLDivElement>(null);
  const atEnd = useRef(true);
  const length = entries.length + working.length;

  useLayoutEffect(() => {
    const list = box.current;
    if (list && length && atEnd.current) list.scrollTop = list.scrollHeight;
  }, [length]);
  // The cards grow when their documents arrive.
  useEffect(() => {
    const list = box.current;
    if (!list || !length || !globalThis.ResizeObserver) return;
    const seen = new ResizeObserver(() => {
      if (atEnd.current) list.scrollTop = list.scrollHeight;
    });
    for (const one of list.children) seen.observe(one);
    return () => seen.disconnect();
  }, [length]);
  useEffect(() => {
    if (!aim) return;
    atEnd.current = false;
    const card = box.current?.querySelector<HTMLElement>(
      `[data-decision="${aim.card}"]`,
    );
    card?.focus();
    card?.scrollIntoView?.({ block: "start" });
  }, [aim]);

  return (
    <div className={styles.conversation}>
      <h2 className={styles.spoken}>Conversation</h2>
      <div
        ref={box}
        className={styles.entries}
        onScroll={({ currentTarget: list }) => {
          atEnd.current =
            list.scrollHeight - list.scrollTop - list.clientHeight < near;
        }}
      >
        {!length && <p className={styles.quiet}>Nothing happened yet.</p>}
        {entries.map((entry, index) => (
          <Entry
            // Entries are only added, and have no ids of their own.
            key={entry.decision?.id ?? `${entry.at} ${index}`}
            entry={entry}
            {...props}
          />
        ))}
        {working.map((run) => (
          <AtWork key={run.jobId} run={run} people={names.people} />
        ))}
      </div>
      <Write {...props} />
    </div>
  );
}

function Entry({ entry, item, cards, names }: Props & { entry: ItemEntry }) {
  const { at, message, instruction, report, event, decision } = entry;
  const [technical] = useTechnical();
  const { go } = useParts();
  const now = new Date();
  const time = when(new Date(at), now);

  if (entry.asked) {
    const { asked } = entry;
    return (
      <Message
        from="person"
        name={nameOf(names, asked.personId)}
        time={time}
        note={`Sent back to the ${agentName(asked.stage ?? "build")}`}
      >
        {asked.text}
        {asked.along.length > 0 && (
          <ul aria-label="What went along">
            {asked.along.map((one, index) => (
              <li key={index}>
                {one.kind === "finding" ? "Repair: " : ""}
                {one.text}
                {one.place && technical && (
                  <span className={styles.quiet}> {one.place}</span>
                )}
              </li>
            ))}
          </ul>
        )}
      </Message>
    );
  }
  if (event) {
    return <TalkEvent time={time}>{eventText(event, names)}</TalkEvent>;
  }
  if (entry.back) {
    return (
      <Message
        from="app"
        name="Asmodeus"
        time={time}
        note={`Came back to the ${agentName(entry.back.stage)}`}
      >
        <ul aria-label="Why it came back">
          {entry.back.reasons.map((reason, index) => (
            <li key={index}>
              <Written inline text={reason} />
            </li>
          ))}
        </ul>
      </Message>
    );
  }
  if (decision) {
    const card = cards.find((c) => c.decision.id === decision.id) ?? {
      decision,
      item,
      openedAt: decision.createdAt,
      waitsForIds: [],
    };
    return (
      <div data-decision={decision.id} tabIndex={-1} className={styles.card}>
        <Decision card={card} now={now.getTime()} />
      </div>
    );
  }
  if (instruction) {
    return (
      <Message
        from="person"
        name={nameOf(names, instruction.personId)}
        time={time}
        note={instruction.readAt ? "For the agents · Read" : "For the agents"}
      >
        {instruction.text}
      </Message>
    );
  }
  if (report) {
    const agent = agentName(report.stage);
    return (
      <Message
        from="app"
        name={
          report.part
            ? `${agent} · ${partName(report.part)}`
            : (agent as string)
        }
        time={time}
      >
        {report.byHand && <p>A person finished this by hand.</p>}
        <Listed title="Done" items={report.done} />
        <Listed title="Still open" items={report.open} />
        <Worked jobId={report.jobId} people={names.people} />
      </Message>
    );
  }
  if (!message) return null;
  return (
    <Message
      from={message.personId ? "person" : "app"}
      name={message.personId ? nameOf(names, message.personId) : "Asmodeus"}
      time={time}
      {...(message.toOwner && { note: "For the owner" })}
    >
      {message.personId ? message.text : <Written text={message.text} />}
      {message.noAnswerBecause && (
        <p className={styles.quiet}>No answer: {message.noAnswerBecause}</p>
      )}
      {!!message.suggested && item.kind === "idea" && (
        <Button
          onClick={() =>
            go(`/ideas/${item.number}?tab=requirements&show=suggestion`)
          }
        >
          Show it in the text
        </Button>
      )}
      {message.noAnswerBecause === sayYesFirst && (
        <SeeWhatWorks appId={item.appId} />
      )}
    </Message>
  );
}

/** The way to the yes from a question that got no answer. */
function SeeWhatWorks({ appId }: { appId: string }) {
  const first = useFirstWork();
  return (
    <>
      <Button onClick={() => void first.ready(appId, { show: true })}>
        See what will work
      </Button>
      {first.dialog}
    </>
  );
}

function Listed({ title, items }: { title: string; items: string[] }) {
  if (!items.length) return null;
  return (
    <>
      <p className={styles.quiet}>{title}</p>
      <ul>
        {items.map((item) => (
          <li key={item}>
            <Written inline text={item} />
          </li>
        ))}
      </ul>
    </>
  );
}

const waysOf = (kind: Talked["kind"]) => [
  {
    value: "question",
    label: "Ask",
    note: "Answers your question. Changes nothing",
  },
  {
    value: "instruction",
    label: "Agent",
    note: `Goes to the agents of this ${kind}. They act on it`,
  },
];

function Write({ item, maySteer, onStop, reload }: Props) {
  const { me } = useParts();
  const { outbox, connection } = useSession();
  const ways = waysOf(item.kind);
  const label = `Ask about this ${item.kind} or give the agents an instruction`;
  const draft = useDraft(me.person.id, `${item.kind}/${item.id}`, "");
  const [chosen, setChosen] = useState("question");
  const [error, setError] = useState<string>();
  const [waits, setWaits] = useState(false);
  const latest = useRef(draft.value);
  latest.current = draft.value;
  const kind = maySteer ? chosen : "question";
  const wayName = ways.find((one) => one.value === kind)?.label;
  const [said, setSaid] = useState("");

  const first = useFirstWork();
  const asking = useRef(false);
  const send = async () => {
    if (!draft.value.trim() || asking.current) return;
    // A model reads the code to answer. On a no the text stays.
    asking.current = true;
    const go = kind !== "question" || (await first.ready(item.appId));
    asking.current = false;
    const text = latest.current.trim();
    if (!go || !text) return;
    setError(undefined);
    setWaits(!!connection.wait);
    // The outbox has written it down, so the draft can go.
    const answer = outbox.command(
      `/${item.kind}s/${item.id}/messages`,
      { text, kind },
      `The message about ${item.number}`,
    );
    latest.current = "";
    draft.clear();
    answer.then(
      () => {
        setWaits(false);
        reload();
      },
      (reason) => {
        setWaits(false);
        setError(plain(reason));
        if (!latest.current) draft.change(text);
      },
    );
  };

  return (
    <div className={styles.write}>
      <MessageBox
        label={label}
        placeholder={label}
        value={draft.value}
        onValueChange={(text) => {
          setError(undefined);
          draft.change(text);
        }}
        onSend={() => void send()}
        stopLabel="Stop for now"
        {...(onStop && { onStop })}
        {...(error && { error })}
        {...(maySteer && {
          onShiftTab: () => {
            const next = ways.find((one) => one.value !== kind);
            if (!next) return;
            setChosen(next.value);
            setSaid(`Send to: ${next.label}`);
          },
          said,
          options: (
            <PickMenu
              title="Send to"
              options={ways}
              value={kind}
              onPick={setChosen}
              trigger={
                <Button variant="quiet" aria-label={`Send to: ${wayName}`}>
                  {wayName}
                  <Icon name="chevron" />
                </Button>
              }
            />
          ),
        })}
      />
      {kind === "instruction" && (
        <p className={styles.quiet}>
          All agents of this {item.kind} read it at their next checkpoint.
        </p>
      )}
      <p role="status" className={styles.quiet}>
        {waits && later}
      </p>
      {!draft.kept && <NotSaved onRetry={() => draft.change(draft.value)} />}
      {first.dialog}
    </div>
  );
}
