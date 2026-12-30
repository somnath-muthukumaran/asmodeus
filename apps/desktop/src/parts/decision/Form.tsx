// What has to be written before an answer goes off.
import type { StageKey } from "@asmodeus/contracts";
import { Button, TextArea, ViewSwitch } from "@asmodeus/ui";
import { type ReactNode, useEffect, useRef } from "react";
import styles from "./Decision.module.css";

export type FormProps = {
  title: string;
  label: string;
  value: string;
  onValueChange: (value: string) => void;
  /** Stands above the field. */
  before?: ReactNode;
  error?: string | undefined;
  stages?:
    | {
        options: { value: StageKey; label: string }[];
        value: StageKey;
        onValueChange: (stage: StageKey) => void;
      }
    | undefined;
  /** Left out when a button of the card sends it. */
  confirm?:
    | { label: string; onPress: () => void; disabled?: boolean }
    | undefined;
  onCancel: () => void;
  busy: boolean;
};

export function Form({
  title,
  label,
  value,
  onValueChange,
  before,
  error,
  stages,
  confirm,
  onCancel,
  busy,
}: FormProps) {
  const field = useRef<HTMLTextAreaElement>(null);
  const box = useRef<HTMLFieldSetElement>(null);
  useEffect(() => {
    field.current?.focus();
    const form = box.current;
    if (!form || typeof ResizeObserver === "undefined") return;
    // Its buttons stay in view, also when a price comes in above them.
    const watch = new ResizeObserver(() =>
      form.scrollIntoView({ block: "nearest" }),
    );
    watch.observe(form);
    return () => watch.disconnect();
  }, []);
  return (
    <fieldset ref={box} className={styles.form} aria-label={title}>
      {before}
      <TextArea
        ref={field}
        label={label}
        value={value}
        {...(error && { error })}
        onChange={(event) => onValueChange(event.target.value)}
      />
      {stages && (
        <div className={styles.line}>
          <span>Go back to</span>
          <ViewSwitch
            label="Go back to"
            options={stages.options}
            value={stages.value}
            onValueChange={(next) => stages.onValueChange(next as StageKey)}
          />
        </div>
      )}
      <div className={styles.line}>
        {confirm && (
          <Button
            variant="main"
            busy={busy}
            disabled={confirm.disabled}
            onClick={confirm.onPress}
          >
            {confirm.label}
          </Button>
        )}
        <Button variant="quiet" disabled={busy} onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </fieldset>
  );
}
