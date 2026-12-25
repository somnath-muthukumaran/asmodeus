import { Dialog as Radix } from "radix-ui";
import type { ReactNode } from "react";
import { Button } from "../../button/Button.tsx";
import { cx } from "../../cx.ts";
import { useReturnFocus } from "../../dialog/useReturnFocus.ts";
import { Icon } from "../../icon/Icon.tsx";
import hidden from "../../visually-hidden.module.css";
import styles from "./FullWindow.module.css";

export type FullWindowStep = {
  label: string;
  state: "done" | "now" | "next";
};

export type FullWindowProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  steps?: FullWindowStep[];
  /** Names the list of steps for screen readers. */
  stepsLabel?: string;
  stepWords?: Record<FullWindowStep["state"], string>;
  closeLabel?: string;
  children?: ReactNode;
  /** The footer shows when there is a back, a next or a hint. */
  back?: { onClick: () => void; label?: string };
  next?: {
    onClick: () => void;
    label?: string;
    disabled?: boolean;
    busy?: boolean;
  };
  /** Says in the footer why one cannot go on. */
  hint?: string;
};

export function FullWindow({
  open,
  onOpenChange,
  title,
  steps,
  stepsLabel = "Steps",
  stepWords = { done: "Done", now: "Now", next: "Next" },
  closeLabel = "Back",
  children,
  back,
  next,
  hint,
}: FullWindowProps) {
  const focus = useReturnFocus();
  return (
    <Radix.Root open={open} onOpenChange={onOpenChange}>
      <Radix.Portal>
        <Radix.Content
          {...focus}
          className={styles.window}
          aria-describedby={undefined}
        >
          <div className={styles.top}>
            <Radix.Close asChild>
              <Button variant="quiet">
                <Icon name="chevron" className={styles.chevron ?? ""} />
                {closeLabel}
              </Button>
            </Radix.Close>
            <Radix.Title className={styles.title}>{title}</Radix.Title>
          </div>
          <div className={styles.column}>
            {steps && (
              <ol className={styles.steps} aria-label={stepsLabel}>
                {steps.map((step, at) => (
                  <li
                    key={at}
                    className={cx(styles.step, styles[step.state])}
                    aria-current={step.state === "now" ? "step" : undefined}
                    title={step.label}
                  >
                    <span className={styles.bar} />
                    <span className={styles.name}>{step.label}</span>
                    <span className={hidden.hidden}>
                      {stepWords[step.state]}
                    </span>
                  </li>
                ))}
              </ol>
            )}
            {children}
            {(back || next || hint) && (
              <div className={styles.footer}>
                {back && (
                  <Button onClick={back.onClick}>
                    {back.label ?? "Previous"}
                  </Button>
                )}
                <span className={styles.hint}>{hint}</span>
                {next && (
                  <Button
                    variant="main"
                    disabled={next.disabled}
                    busy={next.busy ?? false}
                    onClick={next.onClick}
                  >
                    {next.label ?? "Continue"}
                  </Button>
                )}
              </div>
            )}
          </div>
        </Radix.Content>
      </Radix.Portal>
    </Radix.Root>
  );
}
