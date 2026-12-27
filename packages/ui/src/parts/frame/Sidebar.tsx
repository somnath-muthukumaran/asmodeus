import type { ReactNode } from "react";
import { IconButton } from "../../button/IconButton.tsx";
import { cx } from "../../cx.ts";
import styles from "./Sidebar.module.css";

export type SidebarProps = {
  /** Names the navigation for screen readers. */
  label: string;
  collapsed?: boolean;
  /** What stands at the top. */
  head?: ReactNode;
  /** The button that collapses and expands. `label` says what a press does. */
  toggle?: { label: string; onClick: () => void };
  /** The menu groups. */
  children?: ReactNode;
  /** Stays at the bottom: who is signed in. */
  person?: ReactNode;
  /** Small buttons in a row below the person. */
  tools?: ReactNode;
};

export function Sidebar({
  label,
  collapsed,
  head,
  toggle,
  children,
  person,
  tools,
}: SidebarProps) {
  return (
    <nav
      className={cx(styles.side, collapsed && styles.collapsed)}
      aria-label={label}
    >
      {(head || toggle) && (
        <div className={styles.head}>
          {head && <div className={styles.brand}>{head}</div>}
          {toggle && (
            <IconButton
              icon="sidebar"
              label={toggle.label}
              title={toggle.label}
              aria-expanded={!collapsed}
              onClick={toggle.onClick}
            />
          )}
        </div>
      )}
      <div className={styles.menu}>{children}</div>
      {(person || tools) && (
        <div className={styles.foot}>
          {person}
          {tools && <div className={styles.tools}>{tools}</div>}
        </div>
      )}
    </nav>
  );
}
