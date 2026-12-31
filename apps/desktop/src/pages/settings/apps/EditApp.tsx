import type { AppChange, AppDetails } from "@asmodeus/contracts";
import { Button, Choice, TextField } from "@asmodeus/ui";
import { useState } from "react";
import { useParts } from "../../../parts/context.ts";
import { FormDialog } from "../../../parts/FormDialog.tsx";
import { useRun } from "../../home/useRun.ts";
import { keyPattern } from "../../new-app/words.ts";
import styles from "../Settings.module.css";
import type { SendApp } from "./useApp.ts";

/** The name, the key and where the documents live. */
export function EditApp({
  one,
  all,
  send,
  onClose,
}: {
  one: AppDetails;
  all: AppDetails[];
  send: SendApp;
  onClose: () => void;
}) {
  const { done } = useParts();
  const { busy, refused, run } = useRun();
  const { app, repositories } = one;
  const [name, setName] = useState(app.name);
  const [key, setKey] = useState<string>(app.key);
  const [docs, setDocs] = useState(app.docsRepositoryId ?? "");
  const others = all.filter((other) => other.app.id !== app.id);
  const named = name.trim();
  const nameTaken = others.some(
    (other) => other.app.name.toLowerCase() === named.toLowerCase(),
  );
  const keyTaken = others.some((other) => other.app.key === key);
  const changed =
    named !== app.name ||
    key !== app.key ||
    docs !== (app.docsRepositoryId ?? "");
  const ok = !!named && !nameTaken && !keyTaken && keyPattern.test(key);
  const save = () =>
    run(async () => {
      await send("PUT", "", {
        revision: app.revision,
        name: named,
        key,
        ...(docs && { docsRepositoryId: docs }),
      } satisfies AppChange);
      onClose();
      done("Saved.");
    });
  return (
    <FormDialog
      title={`Edit ${app.name}`}
      lost={changed ? "What you changed here is lost." : undefined}
      onClose={onClose}
    >
      {(close) => (
        <form
          className={styles.form}
          onSubmit={(event) => {
            event.preventDefault();
            if (ok && changed) save();
          }}
        >
          <TextField
            label="Name"
            maxLength={80}
            value={name}
            onChange={(event) => setName(event.target.value)}
            {...(nameTaken && {
              error:
                "There is already an app with this name. Choose another one.",
            })}
          />
          <TextField
            label="Key"
            value={key}
            onChange={(event) =>
              setKey(
                event.target.value
                  .toUpperCase()
                  .replace(/[^A-Z]/g, "")
                  .slice(0, 4),
              )
            }
            {...(keyTaken
              ? { error: `${key} is already used by another app.` }
              : keyPattern.test(key)
                ? {
                    hint:
                      key === app.key
                        ? "It starts the number of every ticket."
                        : `New tickets start with ${key}. The ones that are there keep their number.`,
                  }
                : { error: "Two to four capital letters." })}
          />
          <Choice
            label="Where the documents live"
            options={[
              {
                value: "",
                label: "Only in Asmodeus",
                lines: ["Nothing is written into a repository"],
              },
              ...repositories.map((repository) => ({
                value: repository.id,
                label: repository.name,
                lines: ["Signed documents are saved there, in docs/"],
              })),
            ]}
            value={docs}
            onValueChange={setDocs}
          />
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
              disabled={!ok || !changed}
            >
              Save
            </Button>
          </div>
        </form>
      )}
    </FormDialog>
  );
}
