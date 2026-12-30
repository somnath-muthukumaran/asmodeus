import { Tabs as Radix } from "radix-ui";
import type { ReactNode } from "react";
import { cx } from "../cx.ts";
import styles from "./Tabs.module.css";

export type TabsProps = {
  /** Names the row of tabs. It is not shown. */
  label: string;
  tabs: {
    value: string;
    label: string;
    /** Stands before the name, such as a mark. */
    start?: ReactNode;
    /** A number behind the name. Nothing is shown without one. */
    count?: ReactNode;
    /** The number says what waits for the person. */
    waits?: boolean;
    content: ReactNode;
  }[];
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  /** Buttons at the end of the row. */
  end?: ReactNode;
  /** Stands beside every panel. The tabs then fill the height they are given. */
  beside?: ReactNode;
};

export function Tabs({
  label,
  tabs,
  value,
  defaultValue = tabs[0]?.value,
  onValueChange,
  end,
  beside,
}: TabsProps) {
  const panels = tabs.map((tab) => (
    <Radix.Content key={tab.value} className={styles.panel} value={tab.value}>
      {tab.content}
    </Radix.Content>
  ));
  return (
    <Radix.Root
      {...(beside !== undefined && { className: styles.filled })}
      {...(value === undefined ? { defaultValue } : { value })}
      {...(onValueChange && { onValueChange })}
    >
      <div className={styles.row}>
        <Radix.List className={styles.list} aria-label={label}>
          {tabs.map((tab) => (
            <Radix.Trigger
              key={tab.value}
              className={styles.tab}
              value={tab.value}
            >
              {tab.start && <span className={styles.start}>{tab.start}</span>}
              {tab.label}
              {!!tab.count && (
                <>
                  {" "}
                  <span className={cx(styles.count, tab.waits && styles.waits)}>
                    {tab.count}
                  </span>
                </>
              )}
            </Radix.Trigger>
          ))}
        </Radix.List>
        {end && <div className={styles.end}>{end}</div>}
      </div>
      {beside === undefined ? (
        panels
      ) : (
        <div className={styles.body}>
          <div className={styles.main}>{panels}</div>
          {beside}
        </div>
      )}
    </Radix.Root>
  );
}
