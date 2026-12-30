// The agent that works on a ticket that was made here, with a way to stop it.
import type {
  CommandAnswer,
  Ticket,
  TicketProgress,
} from "@asmodeus/contracts";
import { Button } from "@asmodeus/ui";
import { useEffect, useRef, useState } from "react";
import { useLoaded, useSession } from "../../lib/session.ts";
import styles from "./Home.module.css";
import { later, useRun } from "./useRun.ts";

export function AgentAtWork({ id, own }: { id: string; own: boolean }) {
  const { outbox } = useSession();
  const progress = useLoaded<TicketProgress[]>("/ticket-progress", [
    "ticket",
    "task",
    "stage_run",
    "job",
  ]);
  const ticket = useLoaded<Ticket>(`/tickets/${id}`, ["ticket"]);
  const { busy, refused, waits, run } = useRun();
  const [stopped, setStopped] = useState<CommandAnswer["effect"]>();
  const line = useRef<HTMLDivElement>(null);

  // The button is gone: the focus goes to what it led to.
  useEffect(() => {
    if (stopped) line.current?.focus();
  }, [stopped]);

  const paused = !!ticket.data?.flags?.some((flag) => flag.kind === "paused");
  const working = !!progress.data?.some(
    (one) => one.ticketId === id && one.working > 0,
  );
  const text = paused
    ? "Paused. You can continue it on the ticket’s page."
    : stopped === "later"
      ? "It stops when the merge is done."
      : working
        ? "An agent works on it now"
        : undefined;
  if (!text) return null;

  return (
    <div ref={line} tabIndex={-1} className={styles.work}>
      <span role="status">{text}</span>
      {own && working && !paused && !stopped && (
        <Button
          busy={busy}
          onClick={() =>
            run(async () => {
              const answer = await outbox.command<CommandAnswer>(
                "/commands/pause",
                { itemKind: "ticket", itemId: id },
                "Stopping the work",
              );
              setStopped(answer.effect);
            })
          }
        >
          Stop
        </Button>
      )}
      {waits && <span role="status">{later}</span>}
      {refused && (
        <span role="alert" className={styles.refused}>
          {refused}
        </span>
      )}
    </div>
  );
}
