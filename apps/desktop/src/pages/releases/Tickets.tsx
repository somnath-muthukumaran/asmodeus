// The dialogs that add tickets to a release and move them away.
import type { Release, Ticket } from "@asmodeus/contracts";
import { Button, Checkbox, Choice } from "@asmodeus/ui";
import { useState } from "react";
import { useSession } from "../../lib/session.ts";
import { useParts } from "../../parts/context.ts";
import { FormDialog } from "../../parts/FormDialog.tsx";
import { useRun } from "../home/useRun.ts";
import { count, dayOf, stateName } from "../tickets/words.ts";
import { builtOn, type Row, titlesOf } from "./facts.ts";
import styles from "./Releases.module.css";

const isOpen = ({ state }: Release) =>
  state === "planned" || state === "merging";

export function MoveTickets({
  release,
  releases,
  rows,
  ids,
  onClose,
  reload,
}: {
  release: Release;
  releases: Release[];
  rows: Row[];
  ids: string[];
  onClose: () => void;
  reload: () => void;
}) {
  const { outbox } = useSession();
  const { done } = useParts();
  const { busy, refused, run } = useRun();
  const [today] = useState(() => new Date());
  const others = releases
    .filter(
      (one) =>
        one.appId === release.appId && one.id !== release.id && isOpen(one),
    )
    .sort((a, b) => (a.date ?? "9999").localeCompare(b.date ?? "9999"));
  const [into, setInto] = useState(others[0]?.id ?? "none");
  const all = builtOn(ids, rows);
  const chosen = rows.filter((row) => ids.includes(row.item.ticket.id));
  const also = rows.filter(
    ({ item: { ticket } }) =>
      all.includes(ticket.id) && !ids.includes(ticket.id),
  );
  const one = chosen.length === 1;
  const title = one ? titlesOf(chosen) : count(chosen.length, "ticket");

  const move = () =>
    run(async () => {
      const target = others.find((other) => other.id === into);
      // The later release takes them. Without one, this release lets them go.
      const [changed, ticketIds] = target
        ? [target, [...target.ticketIds, ...all]]
        : [release, release.ticketIds.filter((id) => !all.includes(id))];
      await outbox.change(
        `/releases/${changed.id}`,
        { ticketIds, revision: changed.revision },
        `Moving ${title}`,
      );
      done(
        `${all.length === 1 ? `${title} is` : `${count(all.length, "ticket")} are`} in ${target ? target.name : "no release"} now.`,
      );
      reload();
      onClose();
    });

  return (
    <FormDialog
      title={`Move ${title}`}
      description={[
        !one && `${titlesOf(chosen)}.`,
        `Work on ${one ? "it" : "them"} goes on.`,
        also.length > 0 &&
          `${titlesOf(also)} ${also.length === 1 ? "is built on it and moves" : "are built on it and move"} too.`,
      ]
        .filter(Boolean)
        .join(" ")}
      onClose={onClose}
    >
      {(close) => (
        <div className={styles.form}>
          <Choice
            label="Release"
            value={into}
            onValueChange={setInto}
            options={[
              ...others.map((other) => ({
                value: other.id,
                label: other.name,
                lines: [
                  [
                    other.date && `Planned for ${dayOf(other.date, today)}`,
                    other.ticketIds.length
                      ? count(other.ticketIds.length, "ticket")
                      : "no tickets yet",
                  ]
                    .filter(Boolean)
                    .join(" · "),
                ],
              })),
              {
                value: "none",
                label: "No release yet",
                lines: ["It stays in Tickets until someone picks a release"],
              },
            ]}
            {...(refused && { error: refused })}
          />
          <span className={styles.buttons}>
            <Button variant="main" busy={busy} onClick={move}>
              {all.length === 1 ? "Move" : `Move ${all.length} tickets`}
            </Button>
            <Button onClick={close}>Cancel</Button>
          </span>
        </div>
      )}
    </FormDialog>
  );
}

/** Finished work that stays on its own branch goes into no release. */
const fits = (ticket: Ticket) =>
  !["released", "cancelled"].includes(ticket.state) &&
  (ticket.state !== "ready_to_release" ||
    ticket.repositories.every((repository) => repository.merged));

export const freeTickets = (release: Release, tickets: Ticket[]) =>
  tickets.filter(
    (ticket) =>
      ticket.appId === release.appId && !ticket.releaseId && fits(ticket),
  );

export function AddTickets({
  release,
  tickets,
  onClose,
  reload,
}: {
  release: Release;
  tickets: Ticket[];
  onClose: () => void;
  reload: () => void;
}) {
  const { outbox } = useSession();
  const { done } = useParts();
  const { busy, refused, run } = useRun();
  const [picked, setPicked] = useState<string[]>([]);
  const free = freeTickets(release, tickets);
  const add = () =>
    run(async () => {
      await outbox.change(
        `/releases/${release.id}`,
        {
          ticketIds: [...release.ticketIds, ...picked],
          revision: release.revision,
        },
        `Adding ${count(picked.length, "ticket")}`,
      );
      done(`${count(picked.length, "ticket")} added.`);
      reload();
      onClose();
    });
  return (
    <FormDialog
      title="Add tickets"
      description={
        free.length
          ? "These tickets have no release yet."
          : "Every open ticket has a release already."
      }
      onClose={onClose}
    >
      {(close) => (
        <div className={styles.form}>
          {free.length > 0 && (
            <fieldset className={styles.picks}>
              <legend className={styles.spoken}>
                Tickets without a release
              </legend>
              {free.map((ticket) => (
                <Checkbox
                  key={ticket.id}
                  label={ticket.title}
                  hint={`${ticket.number} · ${stateName(ticket.state)}`}
                  checked={picked.includes(ticket.id)}
                  onCheckedChange={(on) =>
                    setPicked(
                      on
                        ? [...picked, ticket.id]
                        : picked.filter((id) => id !== ticket.id),
                    )
                  }
                />
              ))}
            </fieldset>
          )}
          {refused && (
            <p className={styles.bad} role="alert">
              {refused}
            </p>
          )}
          <span className={styles.buttons}>
            {free.length > 0 && (
              <Button
                variant="main"
                busy={busy}
                disabled={!picked.length}
                onClick={add}
              >
                {picked.length
                  ? `Add ${count(picked.length, "ticket")}`
                  : "Add tickets"}
              </Button>
            )}
            <Button onClick={close}>{free.length ? "Cancel" : "Close"}</Button>
          </span>
        </div>
      )}
    </FormDialog>
  );
}
