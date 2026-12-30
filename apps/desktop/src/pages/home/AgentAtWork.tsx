// The agent that works on a ticket that was made here.
import type { Ticket } from "@asmodeus/contracts";
import { useLoaded } from "../../lib/session.ts";
import styles from "./Home.module.css";
import { useWorking } from "./useStop.ts";

export function AgentAtWork({ id }: { id: string }) {
  const working = useWorking().includes(id);
  const ticket = useLoaded<Ticket>(`/tickets/${id}`, ["ticket"]);
  const paused = !!ticket.data?.flags?.some((flag) => flag.kind === "paused");
  const text = paused
    ? "Paused. You can continue it on the ticket’s page."
    : working
      ? "An agent works on it now"
      : undefined;
  if (!text) return null;
  return (
    <div className={styles.work}>
      <span role="status">{text}</span>
    </div>
  );
}
