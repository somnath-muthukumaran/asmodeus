import { AlertDialog as Radix } from "radix-ui";
import type { ReactElement, ReactNode } from "react";
import { Button } from "../button/Button.tsx";
import { cx } from "../cx.ts";
import styles from "./Dialog.module.css";
import { useReturnFocus } from "./useReturnFocus.ts";

export type ConfirmDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The question. */
  title: string;
  /** What happens when the person says yes. */
  description: string;
  /** The words on the button that does it, for example "Delete". */
  confirmLabel: string;
  cancelLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  /** Leaves the dialog open after yes; whoever opened it closes it. */
  stays?: boolean;
  /** The work is under way: no second yes, and no way out yet. */
  busy?: boolean;
  /** Why it did not work, as a sentence. */
  error?: string | undefined;
  trigger?: ReactElement;
  children?: ReactNode;
};

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  cancelLabel = "Cancel",
  danger,
  onConfirm,
  stays = false,
  busy = false,
  error,
  trigger,
  children,
}: ConfirmDialogProps) {
  const focus = useReturnFocus();
  return (
    <Radix.Root open={open} onOpenChange={onOpenChange}>
      {trigger && <Radix.Trigger asChild>{trigger}</Radix.Trigger>}
      <Radix.Portal>
        <Radix.Overlay className={styles.scrim} />
        <Radix.Content
          {...focus}
          className={cx(styles.box, styles.centre)}
          onEscapeKeyDown={(event) => {
            if (busy) event.preventDefault();
          }}
        >
          <Radix.Title className={styles.title}>{title}</Radix.Title>
          <Radix.Description className={styles.description}>
            {description}
          </Radix.Description>
          {children}
          {error && (
            <p className={styles.error} role="alert">
              {error}
            </p>
          )}
          <div className={styles.footer}>
            <Radix.Cancel asChild>
              <Button disabled={busy}>{cancelLabel}</Button>
            </Radix.Cancel>
            <Radix.Action asChild>
              <Button
                variant="main"
                className={danger ? styles.confirmDanger : undefined}
                busy={busy}
                onClick={(event) => {
                  // Keeps Radix from closing it.
                  if (stays) event.preventDefault();
                  onConfirm();
                }}
              >
                {confirmLabel}
              </Button>
            </Radix.Action>
          </div>
        </Radix.Content>
      </Radix.Portal>
    </Radix.Root>
  );
}
