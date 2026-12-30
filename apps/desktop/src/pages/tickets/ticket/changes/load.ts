import type { TicketChanges } from "@asmodeus/contracts";
import { useLoaded } from "../../../../lib/session.ts";

export const useChanges = (ticketId: string) =>
  useLoaded<TicketChanges>(`/tickets/${ticketId}/changes`, [
    "job",
    "stage_run",
    "decision",
    "ticket",
    "task",
  ]);
