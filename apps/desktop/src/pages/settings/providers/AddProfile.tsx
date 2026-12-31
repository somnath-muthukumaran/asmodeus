import type { ProviderRules } from "@asmodeus/contracts";
import { Button, TextField } from "@asmodeus/ui";
import { useState } from "react";
import { useSession } from "../../../lib/session.ts";
import { FormDialog } from "../../../parts/FormDialog.tsx";
import { useRun } from "../../home/useRun.ts";
import { providerName } from "../../running/rows.ts";
import styles from "../Settings.module.css";
import { notYet, profilesOf } from "./words.ts";

/** A coding tool once more, with an account or an endpoint of its own. */
export function AddProfile({
  base,
  rules,
  onClose,
  onAdded,
}: {
  base: string;
  rules: ProviderRules;
  onClose: () => void;
  onAdded: (name: string) => void;
}) {
  const { api } = useSession();
  const { busy, refused, run } = useRun();
  const [name, setName] = useState(`${providerName(base)} · Work`);
  const [endpoint, setEndpoint] = useState("");
  const add = () =>
    run(async () => {
      const profile = {
        key: `profile-${crypto.randomUUID()}`,
        name: name.trim(),
        base,
        ...(endpoint.trim() && { endpoint: endpoint.trim() }),
      };
      await api.request("/provider-rules", {
        method: "PUT",
        body: { ...rules, profiles: [...profilesOf(rules), profile] },
      });
      onAdded(profile.name);
    });
  return (
    <FormDialog
      title={`A profile of ${providerName(base)}`}
      description={`It has its own account or endpoint, such as a work account. ${notYet}`}
      onClose={onClose}
    >
      {(close) => (
        <form
          className={styles.form}
          onSubmit={(event) => {
            event.preventDefault();
            if (name.trim().length >= 3) add();
          }}
        >
          <TextField
            label="Name"
            value={name}
            maxLength={60}
            onChange={(event) => setName(event.target.value)}
          />
          <TextField
            label="Endpoint"
            hint="Leave it empty to use the provider’s own. Never write a key here."
            placeholder="https://ai.example.com"
            value={endpoint}
            onChange={(event) => setEndpoint(event.target.value)}
            {...(refused && { error: refused })}
          />
          <div className={styles.buttons}>
            <Button onClick={close}>Cancel</Button>
            <Button
              variant="main"
              type="submit"
              busy={busy}
              disabled={name.trim().length < 3}
            >
              Add profile
            </Button>
          </div>
        </form>
      )}
    </FormDialog>
  );
}
