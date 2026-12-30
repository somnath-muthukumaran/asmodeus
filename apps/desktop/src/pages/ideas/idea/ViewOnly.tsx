// One line for those who may only look: who can change it, and a way to ask.
import type { Idea, PersonShort } from "@asmodeus/contracts";
import { Button, PageState, TextArea } from "@asmodeus/ui";
import { useState } from "react";
import { whoCan } from "../../../app/words.ts";
import { useSession } from "../../../lib/session.ts";
import { useParts } from "../../../parts/context.ts";
import { FormDialog } from "../../../parts/FormDialog.tsx";
import { later, useRun } from "../../home/useRun.ts";
import styles from "../../tickets/ticket/Ticket.module.css";

export function ViewOnly({
  idea,
  owner,
  reload,
}: {
  idea: Idea;
  owner: PersonShort | undefined;
  reload: () => void;
}) {
  const { me } = useParts();
  const [asking, setAsking] = useState(false);
  const roles = whoCan(me.access, "ideas", "edit");
  return (
    <>
      <PageState
        kind="view_only"
        text={
          owner
            ? `You can view this idea. ${owner.name} can change it. So can ${roles.charAt(0).toLowerCase()}${roles.slice(1)}.`
            : `You can view this idea. ${roles} can change it.`
        }
        action={
          owner && (
            <Button onClick={() => setAsking(true)}>Ask {owner.name}</Button>
          )
        }
      />
      {asking && owner && (
        <Ask
          idea={idea}
          owner={owner}
          onClose={() => setAsking(false)}
          reload={reload}
        />
      )}
    </>
  );
}

function Ask({
  idea,
  owner,
  onClose,
  reload,
}: {
  idea: Idea;
  owner: PersonShort;
  onClose: () => void;
  reload: () => void;
}) {
  const { done } = useParts();
  const { outbox, connection } = useSession();
  const { busy, refused, run } = useRun();
  const [text, setText] = useState("");
  const [missing, setMissing] = useState(false);
  const error = missing ? "Say what should change." : refused;
  const send = () =>
    run(async () => {
      if (connection.wait) done(later);
      await outbox.command(
        `/ideas/${idea.id}/messages`,
        { text: text.trim(), kind: "to_owner" },
        `The message about ${idea.number}`,
      );
      reload();
      done(`Sent to ${owner.name}.`);
      onClose();
    });
  return (
    <FormDialog
      title={`Ask ${owner.name}?`}
      description="It is an update in their Inbox, with a link to this page. Everybody who sees this idea can read it."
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
            label="What should change, and why?"
            maxLength={4000}
            value={text}
            onChange={(event) => {
              setMissing(false);
              setText(event.target.value);
            }}
            {...(error && { error })}
          />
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
