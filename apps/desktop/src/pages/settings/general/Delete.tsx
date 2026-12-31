import { Button, SettingsGroup, SettingsRow, TextField } from "@asmodeus/ui";
import { useState } from "react";
import { useSession } from "../../../lib/session.ts";
import { FormDialog } from "../../../parts/FormDialog.tsx";
import { useRun } from "../../home/useRun.ts";
import styles from "../Settings.module.css";

/** Only the Owner sees it. */
export function Delete({ name }: { name: string }) {
  const [open, setOpen] = useState(false);
  return (
    <SettingsGroup heading="Danger zone">
      <SettingsRow
        label={`Delete ${name}`}
        text="This cannot be undone. Export everything first."
      >
        <Button variant="danger" onClick={() => setOpen(true)}>
          Delete organisation
        </Button>
      </SettingsRow>
      {open && <Sure name={name} onClose={() => setOpen(false)} />}
    </SettingsGroup>
  );
}

function Sure({ name, onClose }: { name: string; onClose: () => void }) {
  const { api } = useSession();
  const { busy, refused, run } = useRun();
  const [typed, setTyped] = useState("");
  return (
    <FormDialog
      title={`Delete ${name}?`}
      description="Every app, ticket, decision and doc in Asmodeus goes, for everyone. Code in your repositories stays."
      onClose={onClose}
    >
      {(close) => (
        <form
          className={styles.form}
          onSubmit={(event) => {
            event.preventDefault();
            if (typed !== name) return;
            run(async () => {
              await api.request("/organisation", {
                method: "DELETE",
                body: { name },
              });
              // Nothing of what the page knows is there any more.
              location.assign("/");
            });
          }}
        >
          <TextField
            label={`Type ${name} to confirm`}
            autoComplete="off"
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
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
              variant="danger"
              busy={busy}
              disabled={typed !== name}
            >
              Delete for good
            </Button>
          </div>
        </form>
      )}
    </FormDialog>
  );
}
