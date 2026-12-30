// A new or declined idea has no page of its own yet: what was written about it,
// and what can be done with it.
import { may } from "@asmodeus/contracts";
import { Button, Status } from "@asmodeus/ui";
import { useParts } from "../../parts/context.ts";
import { FormDialog } from "../../parts/FormDialog.tsx";
import { Time } from "../../parts/time.tsx";
import { count } from "../tickets/words.ts";
import { Actions, Want } from "./Actions.tsx";
import type { Commands } from "./commands.tsx";
import styles from "./Ideas.module.css";
import type { Item } from "./rows.ts";
import { stateName, toneOf } from "./words.ts";

export function Peek({
  item,
  commands,
  onClose,
}: {
  item: Item;
  commands: Commands;
  onClose: () => void;
}) {
  const { me } = useParts();
  const { idea, owner, why } = item;
  const off = idea.state === "declined";
  // One dialog at a time: the question comes in the place of this one.
  const then: Commands = {
    ...commands,
    start: (one) => {
      onClose();
      commands.start(one);
    },
    decline: (one) => {
      onClose();
      commands.decline(one);
    },
  };
  return (
    <FormDialog title={idea.title} onClose={onClose}>
      {() => (
        <div className={styles.peek}>
          <span className={styles.line}>
            <Status tone={toneOf(idea.state)} word={stateName(idea.state)} />
            <span className={styles.number}>{idea.number}</span>
          </span>
          <p className={styles.text}>
            {idea.problem ?? "No problem written yet."}
          </p>
          {idea.whoFor && <p className={styles.text}>For: {idea.whoFor}</p>}
          <p className={styles.quiet}>
            {!me.alone && owner && `${owner.name} · `}
            <Time at={idea.createdAt} />
            {!me.alone && ` · ${count(idea.wantedByIds.length, "vote")}`}
          </p>
          {off && (
            <p className={styles.reason}>
              {why ? `Reason: ${why}` : "This idea was declined."}
            </p>
          )}
          <span className={styles.line}>
            {!me.alone && idea.state === "new" && (
              <Want idea={idea} commands={commands} />
            )}
            <Actions idea={idea} commands={then} />
            {off && may(me, "start", "on") && (
              <Button
                variant="main"
                className={styles.end}
                onClick={() => {
                  onClose();
                  commands.reopen(idea);
                }}
              >
                Reopen
              </Button>
            )}
          </span>
        </div>
      )}
    </FormDialog>
  );
}
