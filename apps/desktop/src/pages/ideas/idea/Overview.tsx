// The open decisions, what the idea is about, and the result of every stage.
import type { Document, InboxCard, MapRow, Ticket } from "@asmodeus/contracts";
import { Button, Tabs, Written } from "@asmodeus/ui";
import { useLoaded } from "../../../lib/session.ts";
import { Decision } from "../../../parts/decision/Decision.tsx";
import ticketStyles from "../../tickets/ticket/Ticket.module.css";
import { listed } from "../../tickets/words.ts";
import { firstWords, type Stage, type Tab } from "./facts.ts";
import styles from "./Idea.module.css";
import { Mark } from "./Mark.tsx";

export function Overview({
  summary,
  stages,
  cards,
  rows,
  tickets,
  onTab,
}: {
  summary: string[];
  stages: Stage[];
  /** The open cards that this person sees. */
  cards: InboxCard[];
  rows: MapRow[];
  tickets: Ticket[];
  onTab: (tab: Tab) => void;
}) {
  const now =
    stages.find((one) => one.state === "now") ??
    stages.findLast((one) => one.state === "done") ??
    stages[0];
  return (
    <div className={ticketStyles.overview}>
      {cards.length > 0 && (
        <section className={styles.cards}>
          <h2 className={ticketStyles.spoken}>Open decisions</h2>
          {cards.map((card) => (
            <Decision key={card.decision.id} card={card} now={Date.now()} />
          ))}
        </section>
      )}
      <section>
        <h2 className={ticketStyles.heading}>Summary</h2>
        {summary.map((text) => (
          <p key={text} className={ticketStyles.summary}>
            {text}
          </p>
        ))}
        {!summary.length && (
          <p className={ticketStyles.quiet}>No problem written yet.</p>
        )}
      </section>
      <section className={styles.stages}>
        <h2 className={ticketStyles.spoken}>Stages</h2>
        <Tabs
          // The stage that is on opens again when another one begins.
          key={now?.key}
          label="Stages"
          defaultValue={now?.key ?? ""}
          tabs={stages.map((stage) => ({
            value: stage.key,
            label: stage.name,
            start: <Mark state={stage.state} />,
            content: (
              <div className={styles.result}>
                <span className={stage.waits ? styles.waits : undefined}>
                  {stage.line}
                </span>
                <Result stage={stage} rows={rows} tickets={tickets} />
                {(stage.state === "done" || stage.state === "now") && (
                  <Button onClick={() => onTab(stage.tab)}>{stage.open}</Button>
                )}
              </div>
            ),
          }))}
        />
      </section>
    </div>
  );
}

function Result({
  stage,
  rows,
  tickets,
}: {
  stage: Stage;
  rows: MapRow[];
  tickets: Ticket[];
}) {
  const names =
    stage.key === "slicing"
      ? tickets.map((one) => one.title)
      : stage.key === "map" || stage.key === "screens"
        ? rows.map((one) => one.name)
        : [];
  if (stage.state === "off") return null;
  if (stage.state === "next") {
    return <p className={ticketStyles.quiet}>{stage.about}</p>;
  }
  if (names.length) return <p>{listed(names)}.</p>;
  if (!stage.document) {
    return <p className={ticketStyles.quiet}>{stage.about}</p>;
  }
  return <Words document={stage.document} />;
}

function Words({ document }: { document: Document }) {
  const read = useLoaded<Document>(`/documents/${document.id}`, ["document"]);
  const text = firstWords(read.data?.content ?? "");
  if (read.error) return <p role="alert">{read.error}</p>;
  return text ? <Written text={text} /> : null;
}
