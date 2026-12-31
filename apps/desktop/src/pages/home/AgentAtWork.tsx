// What happens with a ticket or an idea that was made here.
import type {
  Idea,
  IdeaState,
  IdeasProgress,
  Inbox,
  Ticket,
} from "@asmodeus/contracts";
import type { ReactNode } from "react";
import { useLoaded } from "../../lib/session.ts";
import { counts } from "../../parts/decision/Counting.tsx";
import { Decision } from "../../parts/decision/Decision.tsx";
import { isOpen } from "../../parts/decision/rights.ts";
import styles from "./Home.module.css";
import { useWorking } from "./useStop.ts";

const isPaused = (one: Ticket | Idea | undefined) =>
  !!one?.flags?.some((flag) => flag.kind === "paused");

function Line({ children }: { children: ReactNode }) {
  return (
    <div className={styles.work}>
      <span role="status">{children}</span>
    </div>
  );
}

export function AgentAtWork({ id }: { id: string }) {
  const working = useWorking().includes(id);
  const ticket = useLoaded<Ticket>(`/tickets/${id}`, ["ticket"]);
  if (isPaused(ticket.data))
    return <Line>Paused. You can continue it on the ticket’s page.</Line>;
  return working ? <Line>An agent works on it now</Line> : null;
}

const atWork: Partial<Record<IdeaState, string>> = {
  discovery: "The Shaper reads what is there and asks here if it needs to",
  requirements: "The Shaper writes the requirements",
};

const over: Partial<Record<IdeaState, string>> = {
  declined: "Declined",
  cancelled: "Cancelled",
  done: "Done",
};

/** An idea asks its questions where it was wished for. */
export function IdeaAtWork({ id, decides }: { id: string; decides: string }) {
  const idea = useLoaded<Idea>(`/ideas/${id}`, ["idea"]).data;
  const progress = useLoaded<IdeasProgress>("/idea-progress", [
    "idea",
    "stage_run",
    "job",
  ]).data?.ideas?.find((one) => one.ideaId === id);
  const inbox = useLoaded<Inbox>("/inbox", ["decision", "idea"]);
  if (!idea) return null;
  const cards = (inbox.data?.cards ?? []).filter(
    ({ item, decision }) =>
      item.id === id && (isOpen(decision) || counts(decision)),
  );
  const questions = cards.filter((c) => c.decision.kind === "questions");
  const ended = over[idea.state];
  const why = progress?.why ? `: ${progress.why}` : "";
  const text = ended
    ? `${ended}${why}`
    : idea.state === "new"
      ? decides
      : isPaused(idea)
        ? "Paused. You can continue it on the idea’s page."
        : questions.length
          ? undefined
          : cards.length
            ? "It waits for a decision. Open the idea to read it."
            : progress?.working
              ? (atWork[idea.state] ?? "An agent works on it now")
              : progress && idea.state in atWork
                ? "It waits for an agent"
                : undefined;
  return (
    <>
      {text && <Line>{text}</Line>}
      {questions.map((card) => (
        <Decision key={card.decision.id} card={card} now={Date.now()} />
      ))}
    </>
  );
}
