import { Collapsible } from "radix-ui";
import type { ReactNode } from "react";
import { Count, type CountProps } from "../../chip/Count.tsx";
import { cx } from "../../cx.ts";
import { Icon } from "../../icon/Icon.tsx";
import styles from "./Fold.module.css";

export type FoldProps = {
  title: string;
  count?: CountProps;
  line?: string;
  /** Leave out to let the section hold its own state. */
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  children: ReactNode;
};

export function Fold({
  title,
  count,
  line,
  open,
  defaultOpen,
  onOpenChange,
  children,
}: FoldProps) {
  return (
    <Collapsible.Root
      className={styles.fold}
      {...(open !== undefined && { open })}
      {...(defaultOpen !== undefined && { defaultOpen })}
      {...(onOpenChange && { onOpenChange })}
    >
      <div className={styles.head}>
        <h3 className={styles.heading}>
          <Collapsible.Trigger className={styles.trigger}>
            <Icon name="chevron" className={cx(styles.chevron)} />
            <span className={styles.title}>{title}</span>
          </Collapsible.Trigger>
        </h3>
        {count && <Count {...count} />}
        {line && <span className={styles.line}>{line}</span>}
      </div>
      <Collapsible.Content className={styles.content}>
        {children}
      </Collapsible.Content>
    </Collapsible.Root>
  );
}
