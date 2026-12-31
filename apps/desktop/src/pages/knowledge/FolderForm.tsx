// Makes a folder, or renames and moves one.
import type { KnowledgeFolderLine, KnowledgeTree } from "@asmodeus/contracts";
import { Button, Icon, PickMenu, TextField } from "@asmodeus/ui";
import { useState } from "react";
import { useSession } from "../../lib/session.ts";
import { useParts } from "../../parts/context.ts";
import { FormDialog } from "../../parts/FormDialog.tsx";
import { useRun } from "../home/useRun.ts";
import styles from "./Knowledge.module.css";
import type { Known } from "./Knowledge.tsx";
import { above, placeOf } from "./words.ts";

export function FolderForm({
  known,
  folder,
  parent,
  onClose,
}: {
  known: Known;
  /** Left out for a new one. */
  folder?: KnowledgeFolderLine;
  /** Where a new one is offered first. */
  parent?: string | undefined;
  onClose: () => void;
}) {
  const { done } = useParts();
  const { api, connection } = useSession();
  const { busy, refused, run } = useRun();
  const { appId, tree, reload, open } = known;
  const places = tree.folders.filter(
    (one) =>
      one.holds &&
      (!folder ||
        (!!one.shared === !!folder.shared &&
          !above(tree.folders, one.id).some(({ id }) => id === folder.id))),
  );
  const [name, setName] = useState(folder?.name ?? "");
  const first = folder?.parent ?? parent;
  const [at, setAt] = useState(
    places.some(({ id }) => id === first) ? first : undefined,
  );
  const [missing, setMissing] = useState(false);
  const changed = name.trim() !== (folder?.name ?? "") || at !== folder?.parent;

  const save = () => {
    if (!name.trim() || !at) return setMissing(true);
    const path = `/apps/${appId}/knowledge/folders`;
    run(async () => {
      const body = { name: name.trim(), parent: at };
      const next = await (folder
        ? api.request<KnowledgeTree>(`${path}/${folder.id}`, {
            method: "PUT",
            body: { ...body, revision: folder.revision },
          })
        : api.request<KnowledgeTree>(path, { method: "POST", body }));
      reload();
      onClose();
      done(folder ? "Saved. Links keep working." : "The folder is made.");
      const made = next.folders.find(
        (one) => !tree.folders.some(({ id }) => id === one.id),
      );
      if (!folder && made) open({ folder: made.id });
    });
  };

  return (
    <FormDialog
      title={folder ? "Rename or move" : "New folder"}
      {...(folder && {
        description: "All that is in it moves with it. Links keep working.",
      })}
      lost={
        name.trim() && name.trim() !== folder?.name
          ? "The name is not kept."
          : undefined
      }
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
            label="Name"
            maxLength={80}
            value={name}
            {...(missing &&
              !name.trim() && { error: "Give the folder a name." })}
            onChange={(event) => setName(event.target.value)}
          />
          <div className={styles.part}>
            <PickMenu
              title="In which folder?"
              options={places.map(({ id }) => ({
                value: id,
                label: placeOf(tree.folders, id),
              }))}
              value={at}
              onPick={setAt}
              trigger={
                <Button>
                  {at ? `In ${placeOf(tree.folders, at)}` : "Choose where"}
                  <Icon name="chevron" />
                </Button>
              }
            />
            {missing && !at && (
              <p className={styles.refused} role="alert">
                Choose where the folder stands.
              </p>
            )}
          </div>
          {refused && (
            <p className={styles.refused} role="alert">
              {refused}
            </p>
          )}
          <div className={styles.buttons}>
            <Button onClick={close}>Cancel</Button>
            <Button
              variant="main"
              type="submit"
              busy={busy}
              disabled={!changed || !!connection.wait}
              title={connection.wait}
            >
              {folder ? "Save" : "Make the folder"}
            </Button>
          </div>
        </form>
      )}
    </FormDialog>
  );
}
