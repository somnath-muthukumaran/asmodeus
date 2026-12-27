import { Popover } from "radix-ui";
import type { ReactElement, ReactNode } from "react";
import { IconButton } from "../../button/IconButton.tsx";
import styles from "./Flyout.module.css";

export type FlyoutProps = {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  title: string;
  /** Beside the title, for example when it was looked up. */
  note?: ReactNode;
  /** Small buttons before the one that closes it. */
  actions?: ReactNode;
  closeLabel?: string;
  /** The button that opens it. */
  trigger: ReactElement;
  children: ReactNode;
};

/** A panel beside the sidebar. The page behind it stays usable. */
export function Flyout({
  open,
  onOpenChange,
  title,
  note,
  actions,
  closeLabel = "Close",
  trigger,
  children,
}: FlyoutProps) {
  return (
    <Popover.Root
      {...(open !== undefined && { open })}
      {...(onOpenChange && { onOpenChange })}
    >
      <Popover.Trigger asChild>{trigger}</Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          className={styles.panel}
          aria-label={title}
          side="right"
          align="end"
          sideOffset={12}
          collisionPadding={12}
        >
          <div className={styles.head}>
            <h2 className={styles.title}>{title}</h2>
            <span className={styles.note}>{note}</span>
            {actions}
            <Popover.Close asChild>
              <IconButton icon="close" label={closeLabel} title={closeLabel} />
            </Popover.Close>
          </div>
          {children}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
