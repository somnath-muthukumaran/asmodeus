// What of the app is merged now, what waits for it, and what did not work. One
// ticket goes in after the other, with or without a release.
import { type MergeEntry, may, type Ticket } from "@asmodeus/contracts";
import {
  Icon,
  IconButton,
  Menu,
  type MenuItem,
  RowList,
  Status,
} from "@asmodeus/ui";
import { useSession } from "../../lib/session.ts";
import { plain } from "../../parts/asking.tsx";
import { useParts } from "../../parts/context.ts";
import { later } from "../home/useRun.ts";
import { entryLine } from "./facts.ts";
import styles from "./Releases.module.css";

const words = {
  merging: { tone: "info", word: "Merging" },
  waiting: { tone: "neutral", word: "Waiting" },
  failed: { tone: "bad", word: "Failed" },
} as const;

export function Queue({
  appId,
  appName,
  entries,
  tickets,
  reload,
}: {
  appId: string;
  appName: string | undefined;
  entries: MergeEntry[];
  tickets: Ticket[];
  reload: () => void;
}) {
  const { me, go, done } = useParts();
  const { outbox, connection } = useSession();
  if (!entries.length) return null;

  const mayOrder = may(me, "releases", "edit");
  const waiting = entries
    .filter((entry) => entry.state === "waiting")
    .map((entry) => entry.ticketId);
  const titleOf = (id: string) =>
    tickets.find((ticket) => ticket.id === id)?.title ?? "A ticket";
  const place = async (id: string, at: number) => {
    const ticketIds = waiting.filter((one) => one !== id);
    ticketIds.splice(at, 0, id);
    if (connection.wait) done(later);
    try {
      await outbox.command(
        "/commands/merge-order",
        { appId, ticketIds },
        "The order of the merges",
      );
      done(`${titleOf(id)} is number ${at + 1} of what waits.`);
      reload();
    } catch (error) {
      done(plain(error));
    }
  };
  const actions = (id: string): MenuItem[] => {
    const at = waiting.indexOf(id);
    if (!mayOrder || at < 0 || waiting.length < 2) return [];
    const to = (label: string, next: number) => ({
      label,
      onSelect: () => void place(id, next),
    });
    return [
      ...(at > 0 ? [to("Merge next", 0)] : []),
      ...(at > 1 ? [to("Move up", at - 1)] : []),
      ...(at < waiting.length - 1 ? [to("Move down", at + 1)] : []),
    ];
  };

  const stops = entries.find((entry) => entry.stops);
  return (
    <section aria-labelledby="merge-queue">
      <div className={styles.sectionHead}>
        <h2 id="merge-queue" className={styles.heading}>
          Merge queue{appName ? ` of ${appName}` : ""}
        </h2>
      </div>
      {stops ? (
        <p className={`${styles.bad} ${styles.lead}`} role="status">
          The queue stands still. Only a part of {titleOf(stops.ticketId)} is in
          main.
        </p>
      ) : (
        <p className={`${styles.quiet} ${styles.lead}`}>
          One ticket after the other, each with main as it is then.
        </p>
      )}
      <RowList
        label="Merge queue"
        columns={[
          { header: "State", width: "7rem" },
          { header: "Actions", width: "2.5rem", align: "end" },
        ]}
        onOpen={(number) => go(`/tickets/${number}`)}
        groups={[
          {
            id: "all",
            rows: entries.map((entry) => {
              const ticket = tickets.find((t) => t.id === entry.ticketId);
              const items = actions(entry.ticketId);
              const line = entryLine(entry);
              const at = waiting.indexOf(entry.ticketId);
              return {
                id: ticket?.number ?? entry.ticketId,
                number: ticket?.number ?? "",
                title: ticket?.title ?? "A ticket",
                lead: (
                  <span className={styles.place} aria-hidden="true">
                    {at < 0 ? <Icon name="merge" /> : at + 1}
                  </span>
                ),
                ...(entry.state === "waiting"
                  ? { note: line }
                  : {
                      status: {
                        word: line,
                        tone: entry.state === "failed" ? "bad" : "quiet",
                        busy: entry.state === "merging",
                      },
                    }),
                cells: [
                  <Status key="state" {...words[entry.state]} />,
                  items.length > 0 && (
                    <Menu
                      key="actions"
                      align="end"
                      items={items}
                      trigger={
                        <IconButton
                          icon="more"
                          label={`Place of ${ticket?.title ?? "the ticket"} in the queue`}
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
