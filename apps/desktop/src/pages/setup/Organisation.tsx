import { type Me, may, type OrganisationSetup } from "@asmodeus/contracts";
import { Choice, TextField } from "@asmodeus/ui";
import { useState } from "react";
import { whoCan } from "../../app/words.ts";
import { useDraft } from "../../lib/drafts.ts";
import { useSession } from "../../lib/session.ts";
import { ActButton } from "../../parts/ActButton.tsx";
import { useParts } from "../../parts/context.ts";
import { inApp } from "../../shell/index.ts";
import { useRun } from "../home/useRun.ts";
import { JoinTeam } from "./JoinTeam.tsx";
import styles from "./Setup.module.css";
import { type Mostly, mostly } from "./words.ts";

export function Organisation({ onDone }: { onDone: () => void }) {
  const { me } = useParts();
  const { api } = useSession();
  const { busy, refused, run } = useRun();
  const known = me.organisation?.name ?? "";
  const name = useDraft(me.person.id, "setup/name", known);
  const before = mostly.find((one) => one.value === me.person.settings?.mostly);
  const [does, setDoes] = useState<Mostly>(before?.value ?? "lead");
  const mayName = !known || may(me, "settings", "edit");
  const empty = !name.value.trim();

  const send = () => {
    if (empty) return;
    run(async () => {
      await api.request<Me>("/organisation", {
        method: "PUT",
        body: {
          name: mayName ? name.value : known,
          mostly: does,
          timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        } satisfies OrganisationSetup,
      });
      name.clear();
      onDone();
    });
  };

  return (
    <>
      <form
        className={styles.group}
        style={{ gap: "1.25rem" }}
        onSubmit={(event) => {
          event.preventDefault();
          send();
        }}
      >
        <div className={styles.words}>
          <h1 className={styles.title} tabIndex={-1}>
            Set up your organisation
          </h1>
          <p className={styles.text}>
            Apps, people and agent settings live in an organisation. You can
            change all of this later in Settings.
          </p>
        </div>
        <TextField
          label="Organisation name"
          placeholder="The name of your company or team"
          maxLength={80}
          value={mayName ? name.value : known}
          readOnly={!mayName}
          onChange={(event) => name.change(event.target.value)}
          {...(known && {
            hint: mayName
              ? "This is the organisation you have now. Another name here renames it."
              : `${whoCan(me.access, "settings", "edit")} can change the name.`,
          })}
        />
        <div className={styles.group}>
          <Choice
            small
            label="What do you mostly do?"
            options={mostly}
            value={does}
            onValueChange={(value) => setDoes(value as Mostly)}
          />
          <p className={styles.hint} role="status">
            {mostly.find((one) => one.value === does)?.hint}
          </p>
        </div>
        {refused && (
          <p className={styles.error} role="alert">
            {refused}
          </p>
        )}
        <div className={styles.buttons}>
          <ActButton type="submit" variant="main" disabled={empty} busy={busy}>
            Continue
          </ActButton>
        </div>
      </form>
      {me.alone && inApp() && <JoinTeam />}
    </>
  );
}
