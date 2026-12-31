// Makes a product of a finished prototype: which strategy it goes on with.
import {
  type CommandAnswer,
  type Idea,
  may,
  type PrototypePart,
  type Ticket,
} from "@asmodeus/contracts";
import { Button, Choice } from "@asmodeus/ui";
import { useState } from "react";
import { useSession } from "../../lib/session.ts";
import { later, useRun } from "../../pages/home/useRun.ts";
import { about } from "../../pages/settings/strategies/words.ts";
import { useParts } from "../context.ts";
import { FormDialog } from "../FormDialog.tsx";
import { useFirstWork } from "../first-work/FirstWork.tsx";
import { useStrategies } from "../strategies.ts";
import styles from "./Promote.module.css";

export const partWords: Record<PrototypePart, string> = {
  keep: "Keep the code",
  change: "Change the code",
  again: "Build again",
};

/** Finished, and its code stays on its own branch. */
export const staysOut = (tickets: Ticket[]) => {
  const left = tickets.filter((one) => one.state !== "cancelled");
  return (
    left.length > 0 &&
    left.every((one) => one.state === "ready_to_release") &&
    left.some((one) => one.repositories.some((r) => r.commit && !r.merged))
  );
};

export function Promote({
  item,
  onClose,
}: {
  item: { kind: "idea" | "ticket"; id: string; number: string; appId: string };
  onClose: () => void;
}) {
  const { me, go, done } = useParts();
  const { api, outbox, connection } = useSession();
  const { busy, refused, run } = useRun();
  const first = useFirstWork();
  const [strategy, setStrategy] = useState("mvp");
  const choices = useStrategies()
    .rows.filter((row) => row.strategy.lands === "main")
    .map((row) => ({
      value: row.key,
      label: row.strategy.name,
      lines: [about(row)],
    }));
  const starts = may(me, "start", "on");

  const send = async () => {
    if (starts && !(await first.ready(item.appId))) return;
    const sent = outbox.command<CommandAnswer>(
      "/commands/promote",
      { itemKind: item.kind, itemId: item.id, strategy },
      `Making a product of ${item.number}`,
    );
    if (connection.wait) {
      sent.catch(() => {});
      done(later);
      return onClose();
    }
    const { id } = await sent;
    const idea = await api.request<Idea>(`/ideas/${id}`);
    onClose();
    go(`/ideas/${idea.number}`);
    done(
      starts
        ? `${idea.number} makes a product of it.`
        : `${idea.number} waits for a yes to begin.`,
    );
  };

  return (
    <>
      <FormDialog
        title={`Make ${item.number} a product?`}
        description="An agent writes the requirements from the code and from what you said. You approve them, then a plan that says what to keep, change or build again, with its price. Each part gets tests and a review, and you try it before it goes into main. The prototype stays as it is."
        onClose={onClose}
      >
        {(close) => (
          <form
            className={styles.form}
            onSubmit={(event) => {
              event.preventDefault();
              run(send);
            }}
          >
            <Choice
              label="How carefully?"
              options={choices}
              value={strategy}
              onValueChange={setStrategy}
              {...(refused && { error: refused })}
            />
            <span className={styles.line}>
              <Button type="submit" variant="main" busy={busy}>
                Make it a product
              </Button>
              <Button onClick={close}>Not now</Button>
            </span>
          </form>
        )}
      </FormDialog>
      {first.dialog}
    </>
  );
}
