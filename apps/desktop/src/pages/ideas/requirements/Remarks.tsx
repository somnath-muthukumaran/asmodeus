// What people said about words: the comments below a part, and the small form
// that opens when words are chosen.
import type { DocumentComment, PersonShort } from "@asmodeus/contracts";
import {
  Button,
  Checkbox,
  type ChosenWords,
  CommentBeside,
  Flag,
  TextArea,
} from "@asmodeus/ui";
import { useEffect, useRef, useState } from "react";
import { useDraft } from "../../../lib/drafts.ts";
import { useParts } from "../../../parts/context.ts";
import { when } from "../../../parts/time.tsx";
import styles from "./Requirements.module.css";

export const isOpen = (one: DocumentComment) => !one.resolvedAt;

export type Say = (
  path: string,
  body: Record<string, unknown>,
  what: string,
) => Promise<boolean>;

export function Remarks({
  comments,
  people,
  mayChange,
  say,
  onAsk,
  about = (one, words) =>
    one.outdated ? `These words have changed: “${words}”` : `“${words}”`,
}: {
  comments: DocumentComment[];
  people: PersonShort[];
  /** This person may settle the comments of others. */
  mayChange: boolean;
  say: Say;
  onAsk: (comment: DocumentComment) => void;
  /** Says what a comment is about. */
  about?: (comment: DocumentComment, words: string) => string;
}) {
  const { me } = useParts();
  const name = (id: string) =>
    id === me.person.id
      ? "You"
      : (people.find((p) => p.id === id)?.name ?? "Somebody");
  return comments.map((one) => {
    const open = isOpen(one);
    const words =
      one.words.length > 90 ? `${one.words.slice(0, 88)}…` : one.words;
    return (
      <div key={one.id} className={styles.remarks} data-comment={one.id}>
        {one.notRight && (
          <span className={styles.line}>
            <Flag tone={open ? "bad" : "neutral"} word="Not like this" />
            {one.forClient && (
              <span className={styles.quiet}>The client says so</span>
            )}
          </span>
        )}
        <CommentBeside
          who={name(one.personId)}
          {...(one.personId === me.person.id && { person: me.person.name })}
          when={when(new Date(one.createdAt), new Date())}
          text={one.text}
          state={!open ? "resolved" : one.outdated ? "outdated" : "open"}
          note={about(one, words)}
          answers={one.replies.map((reply) => ({
            who: name(reply.personId),
            text: reply.text,
          }))}
          onAnswer={(text) =>
            void say(
              "answer-comment",
              { commentId: one.id, text },
              "The answer to a comment",
            )
          }
          {...((mayChange || one.personId === me.person.id) && {
            onResolve: () =>
              void say(
                "resolve-comment",
                { commentId: one.id, resolved: true },
                "Resolving a comment",
              ),
          })}
        />
        {open && (
          <span>
            <Button variant="quiet" onClick={() => onAsk(one)}>
              Ask the agent about this
            </Button>
          </span>
        )}
      </div>
    );
  });
}

/** What can be done with chosen words. */
export function Chosen({
  documentId,
  chosen,
  writing = false,
  point,
  say,
  onAsk,
  onLink,
  onClose,
}: {
  documentId: string;
  chosen: ChosenWords;
  /** Opens the form at once. */
  writing?: boolean;
  /** The words are a point, which can be marked. */
  point: boolean;
  say: Say;
  onAsk: () => void;
  onLink: () => void;
  onClose: () => void;
}) {
  const { me } = useParts();
  const draft = useDraft(
    me.person.id,
    `document/${documentId}/comment/${chosen.partId}`,
    "",
  );
  const [form, setForm] = useState<"comment" | "not" | undefined>(
    writing || draft.found ? "comment" : undefined,
  );
  const [client, setClient] = useState(false);
  const [missing, setMissing] = useState(false);
  const [busy, setBusy] = useState(false);
  const words =
    chosen.words.length > 90 ? `${chosen.words.slice(0, 88)}…` : chosen.words;
  const box = useRef<HTMLElement>(null);
  useEffect(() => {
    box.current?.scrollIntoView?.({ block: "nearest" });
  }, [form]);
  if (!form) {
    return (
      <div
        ref={(element) => {
          box.current = element;
        }}
        role="toolbar"
        aria-label="Chosen words"
        className={`${styles.chosen} ${styles.line}`}
      >
        <span className={styles.quiet}>“{words}”</span>
        <span className={styles.line}>
          <Button onClick={() => setForm("comment")}>Comment</Button>
          {point && (
            <Button onClick={() => setForm("not")}>Not like this</Button>
          )}
          <Button onClick={onAsk}>Ask the agent</Button>
          <Button onClick={onLink}>Copy link</Button>
          <Button variant="quiet" onClick={onClose}>
            Close
          </Button>
        </span>
      </div>
    );
  }
  const send = async () => {
    if (!draft.value.trim()) return setMissing(true);
    setBusy(true);
    const sent = await say(
      "comment-on-document",
      {
        documentId,
        ...chosen,
        text: draft.value.trim(),
        ...(form === "not" && {
          notRight: true,
          ...(client && { forClient: true }),
        }),
      },
      "The comment",
    );
    setBusy(false);
    if (!sent) return;
    draft.clear();
    onClose();
  };
  return (
    <form
      ref={(element) => {
        box.current = element;
      }}
      className={styles.chosen}
      aria-label={form === "not" ? "Not like this" : "Comment"}
      onSubmit={(event) => {
        event.preventDefault();
        void send();
      }}
    >
      <span className={styles.quiet}>“{words}”</span>
      <TextArea
        autoFocus
        label={form === "not" ? "What should be different?" : "Comment"}
        rows={3}
        maxLength={5000}
        value={draft.value}
        onChange={(event) => {
          setMissing(false);
          draft.change(event.target.value);
        }}
        {...(missing && { error: "Write something first." })}
      />
      {form === "not" && !me.alone && (
        <Checkbox
          label="The client says so"
          checked={client}
          onCheckedChange={(checked) => setClient(checked === true)}
        />
      )}
      <span className={styles.line}>
        <Button type="submit" variant="main" busy={busy}>
          {form === "not" ? "Mark it" : "Comment"}
        </Button>
        <Button
          onClick={() => {
            draft.clear();
            onClose();
          }}
        >
          Cancel
        </Button>
      </span>
    </form>
  );
}
