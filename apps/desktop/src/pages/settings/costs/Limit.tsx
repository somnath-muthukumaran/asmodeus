import type { MonthLimit } from "@asmodeus/contracts";
import { Button, NumberField } from "@asmodeus/ui";
import { useState } from "react";
import { useSession } from "../../../lib/session.ts";
import { useParts } from "../../../parts/context.ts";
import { dollars } from "../../../parts/decision/money.ts";
import { FormDialog } from "../../../parts/FormDialog.tsx";
import { useRun } from "../../home/useRun.ts";
import styles from "../Settings.module.css";

/** Without an app it is the organisation. */
export type LimitOf = { appId?: string; name: string; usd?: number };

/** What an app or the organisation may cost in a month. */
export function Limit({
  of,
  reload,
  onClose,
}: {
  of: LimitOf;
  reload: () => void;
  onClose: () => void;
}) {
  const { api } = useSession();
  const { done } = useParts();
  const { busy, refused, run } = useRun();
  const [usd, setUsd] = useState(of.usd ?? 100);
  const put = async (monthUSD?: number) => {
    const body: MonthLimit = {
      ...(of.appId && { appId: of.appId }),
      ...(monthUSD !== undefined && { monthUSD }),
    };
    await api.request("/costs/limits", { method: "PUT", body });
    reload();
  };
  const set = (next?: number) =>
    run(async () => {
      await put(next);
      done(
        next === undefined
          ? `There is no limit for ${of.name} now.`
          : `The limit for ${of.name} is ${dollars(next)} a month.`,
        () => put(of.usd),
      );
      onClose();
    });
  return (
    <FormDialog
      title={`Monthly limit for ${of.name}`}
      description="When it is reached, agents wait and a decision asks for more."
      onClose={onClose}
    >
      {(close) => (
        <div className={styles.form}>
          <NumberField
            label="Dollars a month"
            value={usd}
            onValueChange={(value) => setUsd(Math.round(value * 100) / 100)}
            min={1}
            max={1_000_000}
            step={10}
          />
          {refused && (
            <p className={styles.refused} role="alert">
              {refused}
            </p>
          )}
          <div className={styles.buttons}>
            <Button onClick={close}>Cancel</Button>
            {of.usd !== undefined && (
              <Button disabled={busy} onClick={() => set()}>
                No limit
              </Button>
            )}
            <Button
              variant="main"
              disabled={busy}
              // What is typed counts once the field is left, so this is never
              // off for being the same.
              onClick={() => (usd === of.usd ? onClose() : set(usd))}
            >
              Save
            </Button>
          </div>
        </div>
      )}
    </FormDialog>
  );
}
