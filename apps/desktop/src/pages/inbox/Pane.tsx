import { Button, IconButton, Status } from "@asmodeus/ui";
import { useRef, useState } from "react";
import { pageAt, sees } from "../../app/pages.ts";
import { useParts } from "../../parts/context.ts";
import { Decision } from "../../parts/decision/Decision.tsx";
import { Entry } from "./Entry.tsx";
import styles from "./Inbox.module.css";
import { type DecisionRow, type Row, waitsFor } from "./rows.ts";
import { type Names, stateOf } from "./words.ts";

const pages = {
  idea: ["/ideas", "Open the idea"],
  ticket: ["/tickets", "Open the ticket"],
  release: ["/releases", "Open the release"],
} as const;

export const rowId = (row: Row) =>
  row.type === "decision" ? row.card.decision.id : `news:${row.at}`;

/**
 * What was chosen comes first, then what the person may decide, then what is
 * open for others, then the rest. The longest wait is at the top.
 */
const rankOf = (row: Row, chosen: string[], me: string) => {
  if (chosen.includes(rowId(row))) return 0;
  if (waitsFor(row, me)) return 1;
  return (row as DecisionRow).open ? 2 : 3;
};

/** One thing with all that waits for it, beside the list. */
export function Pane({
  rows,
  chosen,
  who,
  technical,
  now,
  onClose,
}: {
  rows: [Row, ...Row[]];
  /** The ids of what was opened, when the pane opened. */
  chosen: string[];
  who: Names;
  technical: boolean;
  now: number;
  onClose: () => void;
}) {
  const { me, go } = useParts();
  const { item } = rows[0];
  // An answer does not move its card away from under the pointer.
  const [first] = useState(chosen);
  const ranks = useRef(new Map<string, number>()).current;
  for (const row of rows) {
    const rank = rankOf(row, first, who.me);
    ranks.set(rowId(row), Math.min(ranks.get(rowId(row)) ?? rank, rank));
  }
  const place = (row: Row) => ranks.get(rowId(row)) ?? 0;
  const sorted = [...rows].sort((a, b) => place(a) - place(b) || a.at - b.at);
  const status = stateOf(item);
  const owner =
    item.ownerId === who.me
      ? "you"
      : who.people.find((person) => person.id === item.ownerId)?.name;
  const target =
    item.kind === "idea" || item.kind === "ticket" || item.kind === "release"
      ? pages[item.kind]
      : undefined;
  const path =
    item.kind === "screen"
      ? `/designs/workspace?file=${item.id}`
      : target && item.number && `${target[0]}/${item.number}`;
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
          <Button onClick={() => go(path)}>
            {target?.[1] ?? "Open screen"}
          </Button>
        )}
        <IconButton
          icon="close"
          label="Hide reading pane"
          title="Hide reading pane (Esc)"
          onClick={onClose}
        />
      </header>
      {sorted.map((row, index) =>
        row.type === "decision" ? (
          <Decision
            key={rowId(row)}
            card={row.card}
            now={now}
            chosen={index === 0}
          />
        ) : (
          <Entry key={rowId(row)} row={row} now={now} />
        ),
      )}
    </section>
  );
}
