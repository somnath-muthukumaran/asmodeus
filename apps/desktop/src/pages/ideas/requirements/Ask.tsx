// A question or an instruction about words of the text. It goes into the
// conversation of the idea, where the answer comes too.
import type { Idea } from "@asmodeus/contracts";
import { Button, Choice, TextArea } from "@asmodeus/ui";
import { useState } from "react";
import { useSession } from "../../../lib/session.ts";
import { useParts } from "../../../parts/context.ts";
import { FormDialog } from "../../../parts/FormDialog.tsx";
import { later, useRun } from "../../home/useRun.ts";
import styles from "../../tickets/ticket/Ticket.module.css";

export function Ask({
  idea,
  documentId,
  about,
  words,
  maySteer,
  onClose,
}: {
  idea: Idea;
  documentId: string;
  /** What the text is called, such as "the requirements". */
  about: string;
  words: string | undefined;
  maySteer: boolean;
  onClose: () => void;
}) {
  const { done } = useParts();
  const { outbox, connection } = useSession();
  const { busy, refused, run } = useRun();
  const [text, setText] = useState("");
  const [kind, setKind] = useState("question");
  const [missing, setMissing] = useState(false);
  const error = missing ? "Write something first." : refused;
  const send = () =>
    run(async () => {
      if (connection.wait) done(later);
      await outbox.command(
        `/ideas/${idea.id}/messages`,
        {
          kind,
          ...(kind === "instruction" && { documentId }),
          text: words
            ? `About “${words}” in ${about}: ${text.trim()}`
            : `About ${about}: ${text.trim()}`,
        },
        `The message about ${idea.number}`,
      );
      done(
        kind === "instruction"
          ? "Sent. The changes come as suggestions in the text."
          : "Sent. The answer comes in the conversation.",
      );
      onClose();
    });
  return (
    <FormDialog
      title="Ask the agent"
      {...(words && { description: `“${words}”` })}
      lost={text.trim() ? "The message is not sent." : undefined}
      onClose={onClose}
    >
      {(close) => (
        <form
          className={styles.form}
          onSubmit={(event) => {
            event.preventDefault();
            if (text.trim()) send();
            else setMissing(true);
          }}
        >
          <TextArea
            label="Ask, or say what should change"
            rows={4}
            maxLength={3000}
            value={text}
            onChange={(event) => {
              setMissing(false);
              setText(event.target.value);
            }}
            {...(error && { error })}
          />
          {maySteer && (
            <Choice
              label="What the agent does"
              options={[
                { value: "question", label: "Only answer" },
                { value: "instruction", label: "Suggest changes" },
              ]}
              value={kind}
              onValueChange={setKind}
            />
          )}
          <span className={styles.line}>
            <Button type="submit" variant="main" busy={busy}>
              Send
            </Button>
            <Button onClick={close}>Cancel</Button>
          </span>
        </form>
      )}
    </FormDialog>
  );
}
