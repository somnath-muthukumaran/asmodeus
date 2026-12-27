import { cx } from "../../cx.ts";
import { Icon, type IconName } from "../../icon/Icon.tsx";
import hidden from "../../visually-hidden.module.css";
import styles from "./SidebarButton.module.css";

export type SidebarButtonProps = {
  icon: IconName;
  label: string;
  /** The keys as the person presses them, for example "⌘N". */
  keys?: string;
  /** The same keys for screen readers, for example "Meta+N". */
  keyshortcuts?: string;
  /** Less in the eye than the main one. */
  quiet?: boolean;
  collapsed?: boolean;
  onClick: () => void;
};

/** What a person starts from the sidebar on every page. */
export function SidebarButton({
  icon,
  label,
  keys,
  keyshortcuts,
  quiet,
  collapsed,
  onClick,
}: SidebarButtonProps) {
  return (
    <button
      type="button"
      className={cx(
        styles.button,
        quiet && styles.quiet,
        collapsed && styles.collapsed,
      )}
      title={collapsed ? label : undefined}
      aria-keyshortcuts={keyshortcuts}
      onClick={onClick}
    >
      <Icon name={icon} />
      <span className={cx(styles.label, collapsed && hidden.hidden)}>
        {label}
      </span>
      {keys && !collapsed && (
        <span className={styles.keys} aria-hidden="true">
          {keys}
        </span>
      )}
    </button>
  );
}
