import type { AfterHandBack, CommandAnswer, RunRow } from "@asmodeus/contracts";
import { Button, Choice, Dialog, TextArea, TextField } from "@asmodeus/ui";
import { useEffect, useState } from "react";
import { useDraft } from "../../lib/drafts.ts";
import { useSession } from "../../lib/session.ts";
import { later, useRun } from "../../pages/home/useRun.ts";
import { useParts } from "../context.ts";
import styles from "./TakeOver.module.css";
import { changes, failing, noteFrom, testLine, warnings } from "./words.ts";

const next = [
  {
    value: "go_on",
    label: "Continue the task",
    lines: ["The agent goes on from your changes."],
  },
  {
    value: "finished",
    label: "The task is finished",
    lines: ["Its checks run, and it goes to review."],
  },
];
/** How many files are listed before the rest is counted. */
const shown = 8;

export function HandBackDialog({
  run,
  name,
  onClose,
}: {
  run: RunRow;
  name: string;
  onClose: () => void;
}) {
  const { me, done } = useParts();
  const { outbox } = useSession();
  const hand = run.byHand;
  const files = hand?.files ?? [];
  const tests = hand?.tests;
  const drafted = noteFrom(files);
  const place = `hand/${run.jobId}/${hand?.since}`;
  // Undefined until the person writes, so that the draft follows the files.
  const note = useDraft<string | null>(me.person.id, `${place}/note`, null);
  const why = useDraft(me.person.id, `${place}/why`, "");
  const [then, setThen] = useState<AfterHandBack>("go_on");
  const { busy, refused, waits, run: once } = useRun();

  const open = hand?.state === "open";
  const finishes = then === "finished";
  // They run by themselves, once for each state of the files.
  const wanted = open && !tests && (files.length > 0 || finishes);
  useEffect(() => {
    if (!wanted) return;
    outbox
      .command("/commands/test-by-hand", { jobId: run.jobId }, "The tests")
      .catch(() => {});
  }, [wanted, outbox, run.jobId]);

  const failed = finishes && tests?.outcome === "failed";
  const runs = finishes && (!tests || tests.outcome === "wanted");
  const ready = open && !runs && !(failed && !why.value.trim());
  const text = note.value ?? drafted;
  const back = () =>
    once(async () => {
      await outbox.command<CommandAnswer>(
        "/commands/hand-back",
        {
          jobId: run.jobId,
          next: then,
          ...(text.trim() && { note: text.trim() }),
          ...(failed && { reason: why.value.trim() }),
        },
        `Handing back ${name}`,
      );
      note.clear();
      why.clear();
      done(`${name} is handed back.`);
      onClose();
    });

  const said = warnings(
    files,
    me.alone ? "it needs your yes" : "someone else must say yes to it",
  );
  const good = tests?.outcome === "passed";
  return (
    <Dialog
      open
      onOpenChange={(opened) => {
        if (!opened) onClose();
      }}
      title={`Hand back ${name}`}
      footer={
        <>
          <Button onClick={onClose}>Keep working</Button>
          <Button variant="main" busy={busy} disabled={!ready} onClick={back}>
            {finishes ? "Finish the task" : "Hand back"}
          </Button>
        </>
      }
    >
      <div className={styles.form}>
        <section className={styles.block}>
          <h3>What you changed</h3>
          {files.length ? (
            <ul className={styles.files}>
              {files.slice(0, shown).map((file) => (
                <li key={file.path}>
                  <span className={styles.path}>{file.path}</span>
                  <span className={styles.quiet}>{changes[file.how]}</span>
                </li>
              ))}
              {files.length > shown && (
                <li className={styles.quiet}>{files.length - shown} more</li>
              )}
            </ul>
          ) : (
            <p>Nothing. The agent goes on from its last checkpoint.</p>
          )}
          {said.map((line) => (
            <p key={line} className={styles.warn}>
              {line}
            </p>
          ))}
          {(files.length > 0 || finishes) && (
            <p
              role="status"
              className={
                good
                  ? styles.good
                  : tests?.outcome === "failed"
                    ? styles.bad
                    : styles.quiet
              }
            >
              {testLine(tests)}
            </p>
          )}
        </section>
        <TextArea
          label="A note for the agent"
          {...(files.length > 0 &&
            note.value === null && {
              hint: "Drafted from your changes, edit it as you like",
            })}
          placeholder="What should the agent know?"
          rows={3}
          value={text}
          onChange={(event) => note.change(event.target.value)}
        />
        <Choice
          label="What happens next"
          options={next}
          value={then}
          onValueChange={(value) => setThen(value as AfterHandBack)}
        />
        {failed && tests && (
          <TextField
            label={`${failing(tests)}. Why is the task finished?`}
            placeholder="The reviewer sees your reason"
            value={why.value}
            onChange={(event) => why.change(event.target.value)}
          />
        )}
        {waits && <p role="status">{later}</p>}
        {refused && (
          <p role="alert" className={styles.bad}>
            {refused}
          </p>
        )}
      </div>
    </Dialog>
  );
}
