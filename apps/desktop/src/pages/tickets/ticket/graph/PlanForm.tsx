// Changes which files a task may change, and what it waits for.
import type { Task } from "@asmodeus/contracts";
import { Button, Checkbox, TextArea } from "@asmodeus/ui";
import { useState } from "react";
import { useSession } from "../../../../lib/session.ts";
import { plain } from "../../../../parts/asking.tsx";
import { useParts } from "../../../../parts/context.ts";
import { FormDialog } from "../../../../parts/FormDialog.tsx";
import { useTechnical } from "../../../../parts/technical.tsx";
import { later, useRun } from "../../../home/useRun.ts";
import { titleOf } from "./facts.ts";
import styles from "./Graph.module.css";

export function PlanForm({
  task,
  tasks,
  onClose,
  reload,
}: {
  task: Task;
  tasks: Task[];
  onClose: () => void;
  reload: () => void;
}) {
  const { done } = useParts();
  const { outbox, connection } = useSession();
  const [technical] = useTechnical();
  const { busy, refused, run } = useRun();
  /** As it was when the form was opened, also when somebody changes it now. */
  const [before] = useState(task);
  const [files, setFiles] = useState(before.files.join("\n"));
  const [after, setAfter] = useState(before.dependsOnIds);
  const name = titleOf(before, technical);
  const changed =
    files !== before.files.join("\n") ||
    after.length !== before.dependsOnIds.length ||
    after.some((id) => !before.dependsOnIds.includes(id));

  const save = () => {
    if (!changed) return onClose();
    const send = () =>
      outbox.change(
        `/tasks/${before.id}`,
        {
          revision: before.revision,
          files: files.split("\n").flatMap((file) => file.trim() || []),
          dependsOnIds: after,
        },
        `The plan of ${name}`,
      );
    if (connection.wait) {
      send().catch((error) => done(plain(error)));
      done(later);
      return onClose();
    }
    run(async () => {
      await send();
      reload();
      onClose();
    });
  };

  return (
    <FormDialog
      title={`Change the plan of “${name}”`}
      description="Two tasks that change the same file have to wait for each other."
      lost={changed ? "The change is not saved." : undefined}
      onClose={onClose}
    >
      {(close) => (
        <form
          className={styles.form}
          onSubmit={(event) => {
            event.preventDefault();
            save();
          }}
        >
          <TextArea
            label="Files it may change"
            hint="One in each line."
            value={files}
            onChange={(event) => setFiles(event.target.value)}
          />
          <fieldset className={styles.choices}>
            <legend>Starts after</legend>
            {tasks
              .filter((t) => t.id !== before.id)
              .map((t) => (
                <Checkbox
                  key={t.id}
                  label={titleOf(t, technical)}
                  checked={after.includes(t.id)}
                  onCheckedChange={(on) =>
                    setAfter((ids) =>
                      on ? [...ids, t.id] : ids.filter((id) => id !== t.id),
                    )
                  }
                />
              ))}
          </fieldset>
          {refused && (
            <p className={styles.wrong} role="alert">
              {refused}
            </p>
          )}
          <span className={styles.line}>
            <Button type="submit" variant="main" busy={busy}>
              Save
            </Button>
            <Button onClick={close}>Cancel</Button>
          </span>
        </form>
      )}
    </FormDialog>
  );
}
