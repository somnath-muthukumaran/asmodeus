import { Dialog as Radix } from "radix-ui";
import type { ReactElement, ReactNode } from "react";
import { IconButton } from "../button/IconButton.tsx";
import { cx } from "../cx.ts";
import styles from "./Dialog.module.css";
import { useReturnFocus } from "./useReturnFocus.ts";

export type DialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  /** A button that opens it. Not needed when something else sets `open`. */
  trigger?: ReactElement;
  children?: ReactNode;
  /** The buttons at the bottom. */
  footer?: ReactNode;
};

function Base({
  open,
  onOpenChange,
  title,
  description,
  trigger,
  children,
  footer,
  className,
}: DialogProps & { className: string | undefined }) {
  const focus = useReturnFocus();
  return (
    <Radix.Root open={open} onOpenChange={onOpenChange}>
      {trigger && <Radix.Trigger asChild>{trigger}</Radix.Trigger>}
      <Radix.Portal>
        <Radix.Overlay className={styles.scrim} />
        <Radix.Content
          {...focus}
          className={className}
          {...(description ? {} : { "aria-describedby": undefined })}
        >
          <Radix.Title className={styles.title}>{title}</Radix.Title>
          {description && (
            <Radix.Description className={styles.description}>
              {description}
            </Radix.Description>
          )}
          <div className={styles.body}>{children}</div>
          {footer && <div className={styles.footer}>{footer}</div>}
          {/* Last, so that the focus starts on the content when there is any. */}
          <Radix.Close asChild>
            <IconButton icon="close" label="Close" className={styles.close} />
          </Radix.Close>
        </Radix.Content>
      </Radix.Portal>
    </Radix.Root>
  );
}

export function Dialog(props: DialogProps) {
  return <Base {...props} className={cx(styles.box, styles.centre)} />;
}

export type SidePanelProps = DialogProps & {
  /** For a long form. */
  wide?: boolean;
};

export function SidePanel({ wide = false, ...props }: SidePanelProps) {
  return (
    <Base
      {...props}
      className={cx(styles.box, styles.side, wide && styles.wide)}
    />
  );
}
