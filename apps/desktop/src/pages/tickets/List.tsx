import type { Ticket } from "@asmodeus/contracts";
import {
  Avatar,
  Button,
  Icon,
  PartPill,
  RowList,
  type RowListColumn,
  type RowListRow,
  Status,
} from "@asmodeus/ui";
import { useState } from "react";
import { type Group, type Item, noParts } from "./rows.ts";
import styles from "./Tickets.module.css";
import {
  limit,
  money,
  partName,
  someNotKnown,
  spent,
  stateName,
  taskState,
  toneOf,
} from "./words.ts";

/** How many flags a row shows before it counts the rest. */
const shown = 2;

export type LayoutProps = {
  groups: Group[];
  costs: boolean;
  alone: boolean;
  technical: boolean;
  onOpen: (number: Ticket["number"]) => void;
  /** Takes to the page of a group. */
  go: (to: string) => void;
};

function Checks({ item }: { item: Item }) {
  const checks = item.progress?.checks;
  if (!checks?.total) {
    return (
      <>
        <span aria-hidden="true">—</span>
        <span className={styles.spoken}>No checks yet</span>
      </>
    );
  }
  const { passed, failed, total } = checks;
  const all = passed === total;
  return (
    <span className={all ? styles.good : failed ? styles.bad : undefined}>
      {passed}/{total}
      {(all || failed > 0) && (
        <span className={styles.spoken}>
          {all ? ", all passed" : `, ${failed} failed`}
        </span>
      )}
    </span>
  );
}

function Parts({ item, technical }: { item: Item; technical: boolean }) {
  const parts = item.progress?.parts ?? [];
  if (!parts.length) return noParts(item, technical);
  return (
    <span className={styles.parts}>
      {parts.map((part) => (
        <PartPill
          key={part.part}
          name={partName(part.part, technical)}
          done={part.done}
          total={part.tasks}
          state={taskState(part)}
          busy={part.state === "working" && item.working > 0}
        />
      ))}
    </span>
  );
}

function Spend({ ticket }: { ticket: Ticket }) {
  const { spend, limit: max, priceNotKnown } = ticket;
  if (spend === undefined && priceNotKnown) {
    return (
      <span className={styles.number}>
        price not known
        {max !== undefined && (
          <span className={styles.below}>limit {limit(max)}</span>
        )}
      </span>
    );
  }
  return (
    <span
      className={styles.number}
      title={priceNotKnown ? someNotKnown : undefined}
    >
      {money(spend, max) ?? "—"}
      {priceNotKnown && <span className={styles.spoken}>. {someNotKnown}</span>}
    </span>
  );
}

function rowOf(
  item: Item,
  { costs, alone, technical }: LayoutProps,
): RowListRow {
  const { ticket, flags, owner } = item;
  const rest = flags.slice(shown).map((flag) => flag.word);
  return {
    id: ticket.number,
    number: ticket.number,
    title: ticket.title,
    ...(ticket.kind === "bug" && {
      mark: <Icon name="bug" label="Bug" className={styles.bug} />,
    }),
    flags: rest.length
      ? [
          ...flags.slice(0, shown),
          {
            tone: "neutral",
            word: `+${rest.length}`,
            title: rest.join(" · "),
          },
        ]
      : flags,
    cells: [
      <span key="status">
        <Status tone={toneOf(ticket.state)} word={stateName(ticket.state)} />
        {rest.length > 0 && (
          <span className={styles.spoken}>Also: {rest.join(", ")}</span>
        )}
      </span>,
      <Parts key="parts" item={item} technical={technical} />,
      <Checks key="checks" item={item} />,
      ...(costs ? [<Spend key="spend" ticket={ticket} />] : []),
      ...(alone ? [] : [owner && <Avatar key="owner" name={owner.name} />]),
    ],
  };
}

export function List(props: LayoutProps) {
  const { groups, costs, alone, onOpen, go } = props;
  // The groups that the person folded or unfolded, against how they start.
  const [turned, setTurned] = useState<string[]>([]);
  const folded = groups
    .filter((g) => !!g.folded !== turned.includes(g.id))
    .map((g) => g.id);
  const columns: RowListColumn[] = [
    { header: "Status", width: "9.5rem" },
    { header: "Parts", width: "minmax(9rem, 1fr)" },
    { header: "Checks", width: "3.5rem", align: "end" },
    ...(costs
      ? [{ header: "Spend", width: "7.5rem", align: "end" as const }]
      : []),
    ...(alone
      ? []
      : [{ header: "Owner", width: "3rem", align: "end" as const }]),
  ];
  return (
    <RowList
      label="Tickets"
      titleHeader="Ticket"
      columns={columns}
      folded={folded}
      onFoldedChange={(next) =>
        setTurned(
          groups
            .filter((g) => next.includes(g.id) !== !!g.folded)
            .map((g) => g.id),
        )
      }
      onOpen={onOpen}
      groups={groups.map(({ items, spent: sum, link, folded, ...group }) => ({
        ...group,
        ...(sum && {
          progress: {
            label: "Spent",
            value: sum.usd,
            max: sum.limit,
            valueText: `${sum.atLeast ? "at least " : ""}${spent(sum.usd)} of ${limit(sum.limit)}`,
          },
        }),
        ...(link && {
          action: (
            <Button aria-label={link.name} onClick={() => go(link.to)}>
              {link.label}
            </Button>
          ),
        }),
        rows: items.map((item) => rowOf(item, props)),
      }))}
    />
  );
}
