// What an agent, a person or the repository would change, below its part.
import type { PersonShort, Suggestion } from "@asmodeus/contracts";
import { SuggestedText } from "@asmodeus/ui";
import { useState } from "react";
import { useParts } from "../../../parts/context.ts";
import type { Say } from "./Remarks.tsx";
import styles from "./Requirements.module.css";

export function Suggested({
  suggestions,
  people,
  mayChange,
  say,
}: {
  suggestions: Suggestion[];
  people: PersonShort[];
  mayChange: boolean;
  say: Say;
}) {
  const { me } = useParts();
  const [busy, setBusy] = useState<string>();
  const nameOf = (one: Suggestion) =>
    one.suggestedBy === "agent"
      ? "The agent"
      : one.suggestedBy === "outside"
        ? "The file in the repository"
        : one.personId === me.person.id
          ? "You"
          : (people.find((p) => p.id === one.personId)?.name ?? "Somebody");
  const answer = async (one: Suggestion, accept: boolean, why = "") => {
    setBusy(one.id);
    await say(
      "answer-suggestion",
      { suggestionId: one.id, accept, ...(why && { why }) },
      accept ? "Accepting a suggestion" : "Rejecting a suggestion",
    );
    setBusy(undefined);
  };
  return suggestions.map((one) => (
    <div
      key={one.id}
      className={styles.remarks}
      data-suggestion={one.id}
      tabIndex={-1}
    >
      <SuggestedText
        who={nameOf(one)}
        kind={one.kind}
        why={one.why}
        outdated={one.outdated}
        busy={busy !== undefined}
        {...(one.was !== undefined && { was: one.was })}
        {...(one.text !== undefined && { text: one.text })}
        {...(mayChange && {
          onAccept: () => void answer(one, true),
          onReject: (why: string) => void answer(one, false, why),
        })}
      />
    </div>
  ));
}
