import type {
  AppDetails,
  FoundRun,
  Repository,
  RepositoryChange,
} from "@asmodeus/contracts";
import { Button, TextField } from "@asmodeus/ui";
import { useState } from "react";
import { useParts } from "../../../parts/context.ts";
import { FormDialog } from "../../../parts/FormDialog.tsx";
import { useRun } from "../../home/useRun.ts";
import { corrected, runFields } from "../../new-app/words.ts";
import styles from "../Settings.module.css";
import type { SendApp } from "./useApp.ts";
import { partOf, runOf } from "./words.ts";

/** Corrects what was found in a repository. */
export function HowItRuns({
  one,
  repository,
  send,
  onClose,
}: {
  one: AppDetails;
  repository: Repository;
  send: SendApp;
  onClose: () => void;
}) {
  const { done } = useParts();
  const { busy, refused, run } = useRun();
  const [first] = useState(() => ({
    languages: repository.languages.join(", "),
    settings: (partOf(one, repository.id)?.settings ?? []).join(", "),
    how: runOf(repository, partOf(one, repository.id)),
  }));
  const [now, setNow] = useState(first);
  const parts = (text: string) =>
    text
      .split(",")
      .map((part) => part.trim())
      .filter(Boolean);
  const save = () =>
    run(async () => {
      await send("PUT", `/repositories/${repository.id}`, {
        revision: one.app.revision,
        languages: parts(now.languages),
        run: { ...corrected(now.how), settings: parts(now.settings) },
      } satisfies RepositoryChange);
      onClose();
      done(`Saved how ${repository.name} runs. Agents use it from now on.`);
    });
  return (
    <FormDialog
      title={`How ${repository.name} runs`}
      description="Agents and Asmodeus use these to install, start and test it."
      lost={now === first ? undefined : "What you changed here is lost."}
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
          <TextField
            label="Languages"
            hint="With a comma between them."
            value={now.languages}
            onChange={(event) =>
              setNow({ ...now, languages: event.target.value })
            }
          />
          {runFields.map(([field, label]) => (
            <TextField
              key={field}
              label={label}
              value={now.how[field] ?? ""}
              onChange={(event) =>
                setNow({
                  ...now,
                  how: { ...now.how, [field]: event.target.value } as FoundRun,
                })
              }
            />
          ))}
          <TextField
            label="Settings it needs"
            hint="Only their names, never a value or a key."
            value={now.settings}
            onChange={(event) =>
              setNow({ ...now, settings: event.target.value })
            }
          />
          <p className={styles.small}>
            {"{port}"} stands for the port that it is given.
          </p>
          {refused && (
            <p className={styles.refused} role="alert">
              {refused}
            </p>
          )}
          <div className={styles.buttons}>
            <Button onClick={close}>Cancel</Button>
            <Button
              type="submit"
              variant="main"
              busy={busy}
              disabled={now === first}
            >
              Save
            </Button>
          </div>
        </form>
      )}
    </FormDialog>
  );
}
