// The tickets of a release, in the order they are built.
import { may, type Ticket } from "@asmodeus/contracts";
import {
  Avatar,
  Button,
  Icon,
  IconButton,
  Menu,
  type MenuItem,
  RowList,
  Status,
} from "@asmodeus/ui";
import { useParts } from "../../parts/context.ts";
import { limit, someNotKnown, spent } from "../tickets/words.ts";
import { type Row, statusOfRow } from "./facts.ts";
import styles from "./Releases.module.css";

export function ReleaseTickets({
  rows,
  mayMove,
  onAdd,
  onMove,
  onTakeBack,
}: {
  rows: Row[];
  mayMove: boolean;
  onAdd: () => void;
  onMove: (ticket: Ticket) => void;
  /** Left out when the release is closed for changes. */
  onTakeBack: ((ticket: Ticket) => void) | undefined;
}) {
  const { me, go } = useParts();
  const costs = may(me, "costs", "view");
  const actions = ({ item: { ticket }, merged, entry }: Row) => {
    const items: MenuItem[] = [];
    if (mayMove && !merged && entry?.state !== "merging" && !entry?.takeBack) {
      items.push({
        label: "Move to another release",
        onSelect: () => onMove(ticket),
      });
    }
    if (merged && onTakeBack && may(me, "tickets", "edit", ticket.ownerId)) {
      items.push({
        label: "Take it back",
        note: "out of main",
        onSelect: () => onTakeBack(ticket),
      });
    }
    return items;
  };
  const columns = [
    { header: "Status", width: "9.5rem" },
    { header: "Checks", width: "3.5rem", align: "end" as const },
    ...(costs
      ? [{ header: "Spend", width: "6rem", align: "end" as const }]
      : []),
    ...(me.alone
      ? []
      : [{ header: "Owner", width: "2.5rem", align: "end" as const }]),
    { header: "Actions", width: "2.5rem", align: "end" as const },
  ];
  if (!rows.length) return null;
  return (
    <section>
      <div className={styles.sectionHead}>
        <h2 className={styles.heading}>Tickets, in the order they are built</h2>
        {mayMove && <Button onClick={onAdd}>Add tickets</Button>}
      </div>
      <RowList
        label="Tickets of the release"
        columns={columns}
        onOpen={(number) => go(`/tickets/${number}`)}
        groups={[
          {
            id: "all",
            rows: rows.map((row, at) => {
              const { item, merged, line, tone } = row;
              const { ticket, owner, progress } = item;
              const { passed = 0, total = 0 } = progress?.checks ?? {};
              const items = actions(row);
              return {
                id: ticket.number,
                number: ticket.number,
                title: ticket.title,
                lead: (
                  <span
                    className={`${styles.place} ${merged ? styles.in : ""}`}
                    aria-hidden="true"
                  >
                    {merged ? <Icon name="approve" /> : at + 1}
                  </span>
                ),
                ...(ticket.kind === "bug" && {
                  mark: <Icon name="bug" label="Bug" className={styles.bad} />,
                }),
                ...(merged || tone === "quiet"
                  ? row.entry?.state === "merging"
                    ? { status: { word: line, tone: "quiet", busy: true } }
                    : { note: line }
                  : { status: { word: line, tone } }),
                cells: [
                  <Status key="status" {...statusOfRow(row)} />,
                  <span
                    key="checks"
                    className={`${styles.number} ${total && passed === total ? styles.good : ""}`}
                  >
                    {total ? `${passed}/${total}` : "—"}
                  </span>,
                  ...(costs
                    ? [
                        <span
                          key="spend"
                          className={styles.number}
                          title={
                            ticket.priceNotKnown ? someNotKnown : undefined
                          }
                        >
                          {ticket.spend !== undefined
                            ? spent(ticket.spend)
                            : ticket.priceNotKnown
                              ? "not known"
                              : ticket.limit !== undefined
                                ? `limit ${limit(ticket.limit)}`
                                : "—"}
                        </span>,
                      ]
                    : []),
                  ...(me.alone
                    ? []
                    : [owner && <Avatar key="owner" name={owner.name} />]),
                  items.length > 0 && (
                    <Menu
                      key="actions"
                      align="end"
                      items={items}
                      trigger={
                        <IconButton
                          icon="more"
                          label={`Actions for ${ticket.title}`}
                        />
                      }
                    />
                  ),
                ],
              };
            }),
          },
        ]}
      />
    </section>
  );
}
