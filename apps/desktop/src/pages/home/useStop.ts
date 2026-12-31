// What Stop in the message box of a chat stops: the answer that is being made,
// or else the agent on the newest work that was made here.
import type {
  CommandAnswer,
  IdeasProgress,
  Message,
  TicketProgress,
} from "@asmodeus/contracts";
import { may } from "@asmodeus/contracts";
import { useEffect, useState } from "react";
import { useLoaded, useSession } from "../../lib/session.ts";
import { plain } from "../../parts/asking.tsx";
import { useParts } from "../../parts/context.ts";
import { later } from "./useRun.ts";

/** The tickets and ideas on which an agent works now. */
export function useWorking() {
  const progress = useLoaded<TicketProgress[]>("/ticket-progress", [
    "ticket",
    "task",
    "stage_run",
    "job",
  ]);
  const ideas = useLoaded<IdeasProgress>("/idea-progress", [
    "idea",
    "stage_run",
    "job",
  ]);
  return [
    ...(progress.data ?? []).map((one) => ({ ...one, id: one.ticketId })),
    ...(ideas.data?.ideas ?? []).map((one) => ({ ...one, id: one.ideaId })),
  ]
    .filter((one) => one.working > 0)
    .map((one) => one.id);
}

const isRead = ({ personId, step }: Message) =>
  !!personId && !!step && !["done", "stopped", "failed"].includes(step);

export function useStop(messages: Message[], reload: () => void) {
  const { me, done } = useParts();
  const { outbox, connection } = useSession();
  const working = useWorking();
  // An agent works on to its next checkpoint. Until then it is not stopped twice.
  const [stopped, setStopped] = useState<string[]>([]);
  const atWork = working.join();
  useEffect(() => {
    setStopped((all) => all.filter((id) => atWork.split(",").includes(id)));
  }, [atWork]);
  const send = async (
    id: string,
    path: string,
    body: Record<string, unknown>,
    what: string,
  ) => {
    setStopped((all) => [...all, id]);
    if (connection.wait) done(later);
    try {
      const answer = await outbox.command<CommandAnswer | undefined>(
        path,
        body,
        what,
      );
      if (answer?.effect === "later") done("It stops when the merge is done.");
      reload();
      if (path === "/commands/pause") return;
    } catch (reason) {
      done(plain(reason));
    }
    // From here on the server says how it is.
    setStopped((all) => all.filter((one) => one !== id));
  };

  const read = messages.findLast(isRead);
  if (read && !stopped.includes(read.id)) {
    return {
      working: {
        text: "",
        onStop: () =>
          void send(read.id, `/messages/${read.id}/stop`, {}, "Stopping"),
      },
    };
  }
  // It is one's own: it was made in one's own chat.
  const made = may(me, "running", "edit", me.person.id)
    ? messages
        .flatMap((m) => m.wishes ?? [])
        .findLast(
          ({ itemId }) =>
            !!itemId && working.includes(itemId) && !stopped.includes(itemId),
        )
    : undefined;
  if (!made?.itemId) return {};
  const { itemId, itemKind } = made;
  return {
    onStop: () =>
      void send(
        itemId,
        "/commands/pause",
        { itemKind, itemId },
        "Stopping the work",
      ),
  };
}
