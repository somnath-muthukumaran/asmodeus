import type { StrategyList, StrategyRow } from "@asmodeus/contracts";
import { Button, TextField } from "@asmodeus/ui";
import { useState } from "react";
import { FormDialog } from "../../../parts/FormDialog.tsx";
import { useRun } from "../../home/useRun.ts";
import styles from "./Strategies.module.css";
import { useSend } from "./useSend.ts";

/** Asks for the name of a copy and makes it. */
export function Copy({
  row,
  onClose,
  onMade,
}: {
  row: StrategyRow;
  onClose: () => void;
  onMade: (key: string, name: string) => void;
}) {
  const send = useSend();
  const { busy, refused, run } = useRun();
  const first = `${row.strategy.name} copy`;
  const [name, setName] = useState(first);
  const make = async () => {
    const { strategies }: StrategyList = await send("POST", "/strategies", {
      copyOf: row.key,
      name,
    });
    const made = strategies.at(-1);
    if (made) onMade(made.key, made.strategy.name);
  };
  return (
    <FormDialog
      title={`Copy ${row.strategy.name}`}
      description="Nothing uses the copy until an app is moved to it."
      lost={name === first ? undefined : "The name you wrote is lost."}
      onClose={onClose}
    >
      {(close) => (
        <form
          className={styles.form}
          onSubmit={(event) => {
            event.preventDefault();
            if (name.trim()) run(make);
          }}
        >
          <TextField
            label="Name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            error={refused}
          />
          <div className={styles.buttons}>
            <Button onClick={close}>Cancel</Button>
            <Button
              type="submit"
              variant="main"
              busy={busy}
              disabled={!name.trim()}
            >
              Make the copy
            </Button>
          </div>
        </form>
      )}
    </FormDialog>
  );
}
