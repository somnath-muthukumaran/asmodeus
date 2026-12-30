// Messages, events and decisions in time order, and the box to write in.
import type { InboxCard, Ticket, TicketEntry } from "@asmodeus/contracts";
import {
  Button,
  Choice,
  Message,
  MessageBox,
  NotSaved,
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
import { when } from "../../../parts/time.tsx";
import { later } from "../../home/useRun.ts";
import { partName } from "../words.ts";
import styles from "./Ticket.module.css";
import { agentName, eventText, type Names, nameOf } from "./words.ts";

type Props = {
  ticket: Ticket;
  entries: TicketEntry[];
  cards: InboxCard[];
  names: Names;
  maySteer: boolean;
  aim: { card: string } | undefined;
  reload: () => void;
};

/** Pixels from the end that still count as being there. */
const near = 40;

export function Conversation(props: Props) {
  const { entries, aim } = props;
  const box = useRef<HTMLDivElement>(null);
  const atEnd = useRef(true);
  const length = entries.length;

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
      </div>
      <Write {...props} />
    </div>
  );
}

function Entry({
  entry,
  ticket,
  cards,
  names,
}: Props & { entry: TicketEntry }) {
  const { at, message, instruction, report, event, decision } = entry;
  const now = new Date();
  const time = when(new Date(at), now);

  if (event) {
    return <TalkEvent time={time}>{eventText(event, names)}</TalkEvent>;
  }
  if (decision) {
    const card = cards.find((c) => c.decision.id === decision.id) ?? {
      decision,
      item: {
        kind: "ticket" as const,
        id: ticket.id,
        title: ticket.title,
        number: ticket.number,
        appId: ticket.appId,
        ownerId: ticket.ownerId,
      },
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
        note={instruction.readAt ? "Instruction · Read" : "Instruction"}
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
      </Message>
    );
  }
  if (!message) return null;
  return (
    <Message
      from={message.personId ? "person" : "app"}
      name={message.personId ? nameOf(names, message.personId) : "Asmodeus"}
      time={time}
    >
      {message.personId ? message.text : <Written text={message.text} />}
      {message.noAnswerBecause && (
        <p className={styles.quiet}>No answer: {message.noAnswerBecause}</p>
      )}
      {message.noAnswerBecause === sayYesFirst && (
        <SeeWhatWorks appId={ticket.appId} />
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

const label = "Ask about this ticket or give the agents an instruction";

function Write({ ticket, maySteer, reload }: Props) {
  const { me } = useParts();
  const { outbox, connection } = useSession();
  const draft = useDraft(me.person.id, `ticket/${ticket.id}`, "");
  const [chosen, setChosen] = useState("question");
  const [error, setError] = useState<string>();
  const [waits, setWaits] = useState(false);
  const latest = useRef(draft.value);
  latest.current = draft.value;
  const kind = maySteer ? chosen : "question";

  const first = useFirstWork();
  const asking = useRef(false);
  const send = async () => {
    if (!draft.value.trim() || asking.current) return;
    // A model reads the code to answer. On a no the text stays.
    asking.current = true;
    const go = kind !== "question" || (await first.ready(ticket.appId));
    asking.current = false;
    const text = latest.current.trim();
    if (!go || !text) return;
    setError(undefined);
    setWaits(!!connection.wait);
    // The outbox has written it down, so the draft can go.
    const answer = outbox.command(
      `/tickets/${ticket.id}/messages`,
      { text, kind },
      `The message about ${ticket.number}`,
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
        {...(error && { error })}
        {...(maySteer && {
          options: (
            <Choice
              small
              label="Send as"
              options={[
                { value: "question", label: "Question" },
                { value: "instruction", label: "Instruction" },
              ]}
              value={chosen}
              onValueChange={setChosen}
            />
          ),
        })}
      />
      {kind === "instruction" && (
        <p className={styles.quiet}>
          All agents of this ticket read it at their next checkpoint.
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
