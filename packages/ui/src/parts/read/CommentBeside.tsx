import { useState } from "react";
import { Avatar } from "../../avatar/Avatar.tsx";
import { IconButton } from "../../button/IconButton.tsx";
import { Flag } from "../../chip/Status.tsx";
import { TextField } from "../../field/TextField.tsx";
import hidden from "../../visually-hidden.module.css";
import styles from "./CommentBeside.module.css";

export type CommentBesideProps = {
  who: string;
  /** The name for the picture, when `who` says something like "You". */
  person?: string;
  when: string;
  text: string;
  state?: "open" | "resolved" | "outdated";
  words?: { open: string; resolved: string; outdated: string };
  /** For an outdated comment: what has changed. */
  note?: string;
  answers?: { who: string; text: string }[];
  /** Shows the field for an answer. Enter sends it. */
  onAnswer?: (text: string) => void;
  /** What was typed earlier and not sent. */
  defaultDraft?: string;
  onDraftChange?: (draft: string) => void;
  onResolve?: () => void;
  answerLabel?: string;
  answerPlaceholder?: string;
  resolveLabel?: string;
};

export function CommentBeside({
  who,
  person = who,
  when,
  text,
  state = "open",
  words = { open: "Open", resolved: "Resolved", outdated: "Outdated" },
  note,
  answers = [],
  onAnswer,
  defaultDraft = "",
  onDraftChange,
  onResolve,
  answerLabel = "Reply",
  answerPlaceholder = "Reply, then Enter",
  resolveLabel = "Resolve",
}: CommentBesideProps) {
  const [draft, setDraft] = useState(defaultDraft);
  const change = (value: string) => {
    setDraft(value);
    onDraftChange?.(value);
  };
  const resolved = state === "resolved";

  return (
    <article className={styles.comment} aria-label={`${who}, ${when}`}>
      <div className={styles.head}>
        <Avatar name={person} />
        <span className={styles.who} title={who}>
          {who}
        </span>
        <span className={styles.when}>{when}</span>
        {state === "open" ? (
          <span className={hidden.hidden}>{words.open}</span>
        ) : (
          <Flag tone={resolved ? "good" : "neutral"} word={words[state]} />
        )}
        {onResolve && !resolved && (
          <IconButton
            icon="approve"
            label={resolveLabel}
            title={resolveLabel}
            className={styles.resolve}
            onClick={onResolve}
          />
        )}
      </div>
      {note && <p className={styles.note}>{note}</p>}
      <p className={styles.text}>{text}</p>
      {answers.map((answer, at) => (
        <p key={at} className={styles.answer}>
          <span className={styles.name}>{answer.who}</span> {answer.text}
        </p>
      ))}
      {onAnswer && !resolved && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const answer = draft.trim();
            if (!answer) return;
            onAnswer(answer);
            change("");
          }}
        >
          <TextField
            label={answerLabel}
            hideLabel
            placeholder={answerPlaceholder}
            value={draft}
            onChange={(event) => change(event.target.value)}
          />
        </form>
      )}
    </article>
  );
}
