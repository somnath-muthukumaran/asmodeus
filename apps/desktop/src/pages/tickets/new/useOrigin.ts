// The ticket that a bug may have come from. The server suggests it from what was
// written; only the person makes it count.
import type { components } from "@asmodeus/contracts";
import { useEffect, useState } from "react";
import { useSession } from "../../../lib/session.ts";

type TicketOrigin = components["schemas"]["TicketOrigin"];

export type Origin = Required<
  Pick<TicketOrigin, "ticketId" | "number" | "title">
> &
  Pick<TicketOrigin, "names">;

/** Milliseconds without a letter before the server is asked. */
const still = 500;

/** `text` is empty when there is nothing to ask. */
export function useOrigin(appId: string, text: string) {
  const { api } = useSession();
  const [found, setFound] = useState<{ appId: string; origin: Origin }>();
  const [yes, setYes] = useState<{ appId: string; origin: Origin }>();
  const [no, setNo] = useState<string[]>([]);

  useEffect(() => {
    if (!text || !appId) {
      setFound(undefined);
      return;
    }
    let here = true;
    const waiting = setTimeout(async () => {
      try {
        const answer = await api.request<TicketOrigin>("/tickets/origin", {
          method: "POST",
          body: { appId, text: text.slice(0, 20_000) },
        });
        if (!here) return;
        setFound(
          answer.ticketId ? { appId, origin: answer as Origin } : undefined,
        );
      } catch {
        // Only a suggestion: without it the bug is written as it is.
        if (here) setFound(undefined);
      }
    }, still);
    return () => {
      here = false;
      clearTimeout(waiting);
    };
  }, [api, appId, text]);

  const confirmed = yes?.appId === appId ? yes.origin : undefined;
  const suggested =
    !confirmed && found?.appId === appId && !no.includes(found.origin.ticketId)
      ? found.origin
      : undefined;

  return {
    confirmed,
    suggested,
    accept: () => setYes(found),
    refuse: () => {
      if (suggested) setNo((all) => [...all, suggested.ticketId]);
    },
    undo: () => setYes(undefined),
  };
}
