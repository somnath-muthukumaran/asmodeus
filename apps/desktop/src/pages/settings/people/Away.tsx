// Who decides too while a person is away. It is for oneself, or somebody who
// changes people does it.
import type {
  PersonHolds,
  PersonShort,
  StandInChange,
} from "@asmodeus/contracts";
import { Button, TextField } from "@asmodeus/ui";
import { useState } from "react";
import { useLoaded, useSession } from "../../../lib/session.ts";
import { useParts } from "../../../parts/context.ts";
import { FormDialog } from "../../../parts/FormDialog.tsx";
import { useRun } from "../../home/useRun.ts";
import styles from "../Settings.module.css";
import { PersonPick } from "./PersonPick.tsx";
import { dayFrom, dayText } from "./words.ts";

export function Away({
  person,
  onClose,
}: {
  person: { id: string; name: string };
  onClose: () => void;
}) {
  const { me, done } = useParts();
  const { api, connection } = useSession();
  const { busy, refused, run } = useRun();
  const path = `/people/${encodeURIComponent(person.id)}`;
  const holds = useLoaded<PersonHolds>(`${path}/holds`, ["person"]);
  const everybody = useLoaded<PersonShort[]>("/people", ["person"]);
  const [picked, setPicked] = useState<string>();
  const first = dayFrom(new Date(), 1);
  const [backOn, setBackOn] = useState(() => dayFrom(new Date(), 7));

  const own = person.id === me.person.id;
  const people = (holds.data?.standIns ?? []).flatMap((id) => {
    const one = everybody.data?.find((p) => p.id === id);
    return one ? [one] : [];
  });
  const to = people.find((one) => one.id === picked) ?? people[0];
  const nobody = holds.data && everybody.data && !people.length;
  const failed = refused ?? holds.error ?? everybody.error;
  const send = () =>
    run(async () => {
      if (!to) return;
      await api.request(`${path}/stand-in`, {
        method: "PUT",
        body: { personId: to.id, backOn } satisfies StandInChange,
      });
      done(`${to.name} can decide too, until ${dayText(backOn)}.`, async () => {
        await api.request(`${path}/stand-in`, { method: "DELETE" });
      });
      onClose();
    });
  return (
    <FormDialog
      title={
        own ? "Who stands in for you?" : `Who stands in for ${person.name}?`
      }
      description={
        own
          ? "Both can decide while you are away. You keep everything you own."
          : `Both can decide while ${person.name} is away. ${person.name} keeps everything they own.`
      }
      onClose={onClose}
    >
      {(close) => (
        <form
          className={styles.form}
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            if (to && backOn >= first) send();
          }}
        >
          <PersonPick
            label="Stand-in"
            people={people}
            value={to?.id}
            onPick={setPicked}
          />
          {nobody && (
            <p className={styles.small}>
              Nobody else sees the same work, so nobody can stand in.
            </p>
          )}
          <TextField
            type="date"
            label="Back on"
            min={first}
            value={backOn}
            onChange={(event) => setBackOn(event.target.value)}
            {...(backOn < first && { error: "Choose a day after today." })}
          />
          {failed && (
            <p className={styles.refused} role="alert">
              {failed}
            </p>
          )}
          <div className={styles.buttons}>
            <Button onClick={close}>Cancel</Button>
            <Button
              type="submit"
              variant="main"
              busy={busy}
              disabled={!to || backOn < first || !!connection.wait}
            >
              Name the stand-in
            </Button>
          </div>
        </form>
      )}
    </FormDialog>
  );
}
