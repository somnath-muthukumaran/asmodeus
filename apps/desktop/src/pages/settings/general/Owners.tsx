import type { General, PersonShort } from "@asmodeus/contracts";
import { Button } from "@asmodeus/ui";
import { useState } from "react";
import { useLoaded, useSession } from "../../../lib/session.ts";
import { useParts } from "../../../parts/context.ts";
import { FormDialog } from "../../../parts/FormDialog.tsx";
import { useRun } from "../../home/useRun.ts";
import { PersonPick } from "../people/PersonPick.tsx";
import styles from "../Settings.module.css";
import own from "./General.module.css";

/** Who owns the organisation, and who is asked to take it over. */
export function Owners({
  now,
  owner,
  reload,
}: {
  now: General;
  owner: boolean;
  reload: () => void;
}) {
  const { api } = useSession();
  const { me, done } = useParts();
  const { data: people = [] } = useLoaded<PersonShort[]>("/people", ["person"]);
  const { busy, refused, run } = useRun();
  const [open, setOpen] = useState(false);
  const nameOf = (id: string | undefined) =>
    people.find((one) => one.id === id)?.name ?? "somebody";
  const { offer } = now;
  const names = now.ownerIds.map(nameOf).join(" and ");
  return (
    <>
      <div className={own.line}>
        <span>
          <span className={own.later}>
            {now.ownerIds.length > 1 ? "Owners" : "Owner"}
          </span>{" "}
          {people.length > 0 && names}
        </span>
        {owner && !offer && (
          <Button onClick={() => setOpen(true)}>Transfer ownership</Button>
        )}
      </div>
      {offer && (
        <div className={own.line} role="status">
          <span>
            {offer.personId === me.person.id
              ? `${nameOf(offer.byId)} asks you to become the Owner. Answer in your Inbox.`
              : `Waiting for ${nameOf(offer.personId)} to accept. Until then nothing changes.`}
          </span>
          {owner && (
            <Button
              busy={busy}
              onClick={() =>
                run(async () => {
                  await api.request("/organisation/offer", {
                    method: "DELETE",
                  });
                  reload();
                  done(`${nameOf(offer.personId)} is not asked any more.`);
                })
              }
            >
              Take it back
            </Button>
          )}
        </div>
      )}
      {refused && (
        <p className={styles.refused} role="alert">
          {refused}
        </p>
      )}
      {open && (
        <Offer
          people={people.filter(
            (one) => one.status === "active" && !now.ownerIds.includes(one.id),
          )}
          reload={reload}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

function Offer({
  people,
  reload,
  onClose,
}: {
  people: PersonShort[];
  reload: () => void;
  onClose: () => void;
}) {
  const { api } = useSession();
  const { done } = useParts();
  const { busy, refused, run } = useRun();
  const [id, setId] = useState<string>();
  const send = (personId: string) =>
    run(async () => {
      await api.request("/organisation/offer", {
        method: "POST",
        body: { personId },
      });
      reload();
      done(`${people.find((one) => one.id === personId)?.name} is asked.`);
      onClose();
    });
  return (
    <FormDialog
      title="Who becomes the Owner?"
      description="They get an Inbox card to accept. Until they accept, nothing changes; then you become an Admin."
      onClose={onClose}
    >
      {(close) => (
        <div className={styles.form}>
          <PersonPick
            label="New Owner"
            people={people}
            value={id}
            onPick={setId}
          />
          {!people.length && (
            <p className={styles.small}>
              Nobody else is active. Invite somebody first.
            </p>
          )}
          {refused && (
            <p className={styles.refused} role="alert">
              {refused}
            </p>
          )}
          <div className={styles.buttons}>
            <Button onClick={close}>Cancel</Button>
            <Button
              variant="main"
              busy={busy}
              disabled={!id}
              onClick={() => id && send(id)}
            >
              Ask them
            </Button>
          </div>
        </div>
      )}
    </FormDialog>
  );
}
