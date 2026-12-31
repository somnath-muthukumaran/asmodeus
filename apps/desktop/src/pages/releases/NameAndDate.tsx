// The name and the date of a release: of a new one, and of one that is there.
import type { AppShort, Release } from "@asmodeus/contracts";
import { Button, Choice, TextField } from "@asmodeus/ui";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { useSession } from "../../lib/session.ts";
import { useApps } from "../../parts/apps.ts";
import { useParts } from "../../parts/context.ts";
import { FormDialog } from "../../parts/FormDialog.tsx";
import { useRun } from "../home/useRun.ts";
import { dateText } from "./facts.ts";
import styles from "./Releases.module.css";

type Values = { name: string; date: string };

function Form({
  title,
  text,
  before,
  save,
  send,
  children,
  onClose,
}: {
  title: string;
  text: string;
  before: Values;
  save: string;
  send: (values: Values) => Promise<void>;
  children?: React.ReactNode;
  onClose: () => void;
}) {
  const { busy, refused, waits, run } = useRun();
  const [name, setName] = useState(before.name);
  const [date, setDate] = useState(before.date);
  const [tried, setTried] = useState(false);
  const first = useRef<HTMLInputElement>(null);
  // Before the dialog looks for something to focus.
  useEffect(() => first.current?.focus(), []);

  const values = { name: name.trim(), date };
  const changed = values.name !== before.name || date !== before.date;
  const past = !!date && date < dateText(new Date());
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!values.name || !date) return setTried(true);
    if (!changed) return onClose();
    run(() => send(values));
  };

  return (
    <FormDialog
      title={title}
      description={text}
      lost={
        changed && !busy ? "The name and the date are not saved." : undefined
      }
      onClose={onClose}
    >
      {(close) => (
        <form className={styles.form} onSubmit={submit} noValidate>
          {children}
          <TextField
            ref={first}
            label="Name"
            placeholder="For example: January fixes"
            value={name}
            onChange={(event) => setName(event.target.value)}
            {...(tried && !values.name && { error: "Enter a name." })}
          />
          <TextField
            type="date"
            label="Date"
            value={date}
            onChange={(event) => setDate(event.target.value)}
            {...(tried && !date && { error: "Choose a date." })}
          />
          <p className={styles.warn} role="status">
            {past && "This date is in the past."}
          </p>
          {refused && (
            <p className={styles.bad} role="alert">
              {refused}
            </p>
          )}
          {waits && (
            <p className={styles.quiet}>
              This is sent as soon as the connection is back.
            </p>
          )}
          <span className={styles.buttons}>
            <Button type="submit" variant="main" busy={busy}>
              {save}
            </Button>
            <Button onClick={close}>Cancel</Button>
          </span>
        </form>
      )}
    </FormDialog>
  );
}

export function EditRelease({
  release,
  onClose,
  reload,
}: {
  release: Release;
  onClose: () => void;
  reload: () => void;
}) {
  const { outbox } = useSession();
  const { done } = useParts();
  return (
    <Form
      title="Name and date"
      text="Everyone sees both in Tickets and on each ticket."
      before={{ name: release.name, date: release.date ?? "" }}
      save="Save"
      onClose={onClose}
      send={async (values) => {
        await outbox.change(
          `/releases/${release.id}`,
          { ...values, revision: release.revision },
          `The change of ${release.number}`,
        );
        done("Saved.");
        reload();
        onClose();
      }}
    />
  );
}

/** A new release opens at once, because its tickets come next. */
export function NewRelease({ onClose }: { onClose: () => void }) {
  const { outbox } = useSession();
  const { apps, app } = useApps();
  const { go } = useParts();
  const [picked, setPicked] = useState<string>();
  const into: AppShort | undefined =
    app ?? apps.find((one) => one.id === picked) ?? apps[0];
  return (
    <Form
      title="New release"
      text={`For ${into?.name ?? "this app"}. You add the tickets on the next page.`}
      before={{ name: "", date: "" }}
      save="Create release"
      onClose={onClose}
      send={async (values) => {
        const made = await outbox.command<Release>(
          "/releases",
          { ...values, appId: into?.id },
          `The release ${values.name}`,
        );
        go(`/releases/${made.number}`);
      }}
    >
      {!app && apps.length > 1 && (
        <Choice
          small
          label="App"
          options={apps.map((one) => ({ value: one.id, label: one.name }))}
          value={into?.id ?? ""}
          onValueChange={setPicked}
        />
      )}
    </Form>
  );
}
