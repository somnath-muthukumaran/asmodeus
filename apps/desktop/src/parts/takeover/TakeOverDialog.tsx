import type { ByHandPlace, CommandAnswer, RunRow } from "@asmodeus/contracts";
import { Button, Checkbox, Choice, Dialog } from "@asmodeus/ui";
import { useState } from "react";
import { useSession } from "../../lib/session.ts";
import { later, useRun } from "../../pages/home/useRun.ts";
import styles from "./TakeOver.module.css";

const options = [
  {
    value: "terminal",
    label: "Terminal",
    lines: ["In the task's own folder"],
  },
  {
    value: "editor",
    label: "VS Code",
    lines: ["Opens the same folder in your editor"],
  },
  {
    value: "folder",
    label: "Just the folder",
    lines: ["Work with any tool you like"],
  },
];

export function TakeOverDialog({
  run,
  name,
  onClose,
}: {
  run: RunRow;
  name: string;
  onClose: () => void;
}) {
  const { outbox } = useSession();
  const [where, setWhere] = useState<ByHandPlace>("terminal");
  const [atOnce, setAtOnce] = useState(false);
  const { busy, refused, waits, run: once } = useRun();
  const works = run.state === "working";
  const take = () =>
    once(async () => {
      await outbox.command<CommandAnswer>(
        "/commands/take-over",
        { jobId: run.jobId, where, ...(works && atOnce && { atOnce }) },
        `Taking over ${name}`,
      );
      onClose();
    });
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={`Take over ${name}?`}
      description={
        works
          ? "The agent finishes its current step and saves a checkpoint. Then the task is yours until you hand it back."
          : "The task is yours until you hand it back. The agent waits."
      }
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="main" busy={busy} onClick={take}>
            Take over
          </Button>
        </>
      }
    >
      <div className={styles.form}>
        <Choice
          label="Where to work"
          options={options}
          value={where}
          onValueChange={(next) => setWhere(next as ByHandPlace)}
        />
        {works && (
          <Checkbox
            label="Stop it now, without waiting for the step"
            checked={atOnce}
            onCheckedChange={setAtOnce}
          />
        )}
        {waits && <p role="status">{later}</p>}
        {refused && (
          <p role="alert" className={styles.bad}>
            {refused}
          </p>
        )}
      </div>
    </Dialog>
  );
}
