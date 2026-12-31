// Takes a ticket out of main again.
import {
  type AppShort,
  type Me,
  may,
  type Release,
  type Ticket,
} from "@asmodeus/contracts";
import { useSession } from "../../lib/session.ts";
import { useParts } from "../../parts/context.ts";
import { Why } from "./Why.tsx";

/** Only while it is in main and its release is still open for changes. */
export const mayTakeBack = (me: Me, ticket: Ticket, release?: Release) =>
  ticket.state === "ready_to_release" &&
  ticket.repositories.length > 0 &&
  ticket.repositories.every((repository) => repository.merged) &&
  release?.state !== "ready_to_release" &&
  may(me, "tickets", "edit", ticket.ownerId);

export function TakeBack({
  ticket,
  app,
  onClose,
  reload,
}: {
  ticket: Ticket;
  app: AppShort | undefined;
  onClose: () => void;
  reload: () => void;
}) {
  const { outbox } = useSession();
  const { done } = useParts();
  const names = [...ticket.repositories]
    .reverse()
    .flatMap(
      (one) =>
        app?.repositories?.find((r) => r.id === one.repositoryId)?.name ?? [],
    );
  return (
    <Why
      title={`Take ${ticket.title} out of main?`}
      text={[
        names.length > 1 &&
          `The repositories go back in the opposite order: ${names.join(", then ")}.`,
        "All tests run again, and somebody tries it. Data that was changed is not moved back.",
        "Nothing that is live changes, because Asmodeus does not deploy.",
      ]
        .filter(Boolean)
        .join(" ")}
      label="Reason"
      placeholder="What is wrong with it?"
      save="Take it back"
      onClose={onClose}
      send={async (reason) => {
        await outbox.command(
          "/commands/take-back",
          { ticketId: ticket.id, reason },
          `Taking back ${ticket.number}`,
        );
        done(`${ticket.number} is taken out of main.`);
        reload();
        onClose();
      }}
    />
  );
}
