import type { StrategyRow } from "@asmodeus/contracts";
import { Button, Choice } from "@asmodeus/ui";
import { useState } from "react";
import { FormDialog } from "../../../parts/FormDialog.tsx";
import { strategies } from "../../new-app/words.ts";
import styles from "../Settings.module.css";
import { Move } from "../strategies/Move.tsx";

/** First which one, then what changes with it. */
export function ChangeStrategy({
  app,
  from,
  rows,
  reload,
  onClose,
}: {
  app: { id: string; name: string };
  from: StrategyRow;
  rows: StrategyRow[];
  reload: () => void;
  onClose: () => void;
}) {
  const [key, setKey] = useState(from.key);
  const [to, setTo] = useState<StrategyRow>();
  if (to) {
    return (
      <Move
        app={app}
        from={from}
        to={to}
        onClose={() => {
          reload();
          onClose();
        }}
      />
    );
  }
  return (
    <FormDialog
      title={`Change the strategy of ${app.name}`}
      description={`Work that runs now keeps ${from.strategy.name}. New work follows the other one.`}
      onClose={onClose}
    >
      {(close) => (
        <div className={styles.form}>
          <Choice
            label="Strategy"
            options={strategies(rows)}
            value={key}
            onValueChange={setKey}
          />
          <div className={styles.buttons}>
            <Button onClick={close}>Cancel</Button>
            <Button
              variant="main"
              disabled={key === from.key}
              onClick={() => setTo(rows.find((one) => one.key === key))}
            >
              See what changes
            </Button>
          </div>
        </div>
      )}
    </FormDialog>
  );
}
