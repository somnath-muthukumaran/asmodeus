import { Button, IconButton, Status } from "@asmodeus/ui";
import { pageAt, sees } from "../../app/pages.ts";
import { useParts } from "../../parts/context.ts";
import { Decision } from "../../parts/decision/Decision.tsx";
import { Entry } from "./Entry.tsx";
import styles from "./Inbox.module.css";
import type { DecisionRow, Row } from "./rows.ts";
import { type Names, stateOf } from "./words.ts";

const pages = {
  idea: ["/ideas", "Open the idea"],
  ticket: ["/tickets", "Open the ticket"],
  release: ["/releases", "Open the release"],
} as const;

/** What is still to decide comes first, the longest wait at the top. */
const inOrder = (rows: Row[]) =>
  [...rows].sort(
    (a, b) =>
      Number((b as DecisionRow).open ?? false) -
        Number((a as DecisionRow).open ?? false) || a.at - b.at,
  );

/** One thing with all that waits for it, beside the list. */
export function Pane({
  rows,
  who,
  technical,
  now,
  onClose,
}: {
  rows: [Row, ...Row[]];
  who: Names;
  technical: boolean;
  now: number;
  onClose: () => void;
}) {
  const { me, go } = useParts();
  const { item } = rows[0];
  const status = stateOf(item);
  const owner =
    item.ownerId === who.me
      ? "you"
      : who.people.find((person) => person.id === item.ownerId)?.name;
  const target =
    item.kind === "idea" || item.kind === "ticket" || item.kind === "release"
      ? pages[item.kind]
      : undefined;
  const path = target && item.number && `${target[0]}/${item.number}`;
  const page = path ? pageAt(path)?.page : undefined;

  return (
    <section className={styles.pane} aria-label="Reading pane">
      <header className={styles.paneHead}>
        <div className={styles.about}>
          <p className={styles.meta}>
            {status && <Status {...status} plain />}
            {technical && item.number && (
              <span className={styles.number}>{item.number}</span>
            )}
            {!who.alone && owner && <span>Owned by {owner}</span>}
          </p>
          <h2 className={styles.title}>{item.title}</h2>
        </div>
        {path && page && sees(me, page) && (
          <Button onClick={() => go(path)}>{target?.[1]}</Button>
        )}
        <IconButton
          icon="close"
          label="Hide reading pane"
          title="Hide reading pane (Esc)"
          onClick={onClose}
        />
      </header>
      {inOrder(rows).map((row) =>
        row.type === "decision" ? (
          <Decision key={row.card.decision.id} card={row.card} now={now} />
        ) : (
          <Entry key={`news:${row.at}`} row={row} now={now} />
        ),
      )}
    </section>
  );
}
