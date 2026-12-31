import { Count } from "../../chip/Count.tsx";
import { cx } from "../../cx.ts";
import { Spinner } from "../../feedback/Spinner.tsx";
import { Icon, type IconName } from "../../icon/Icon.tsx";
import { Tooltip } from "../../tooltip/Tooltip.tsx";
import hidden from "../../visually-hidden.module.css";
import { requireWord } from "../../word.ts";
import styles from "./MenuEntry.module.css";

export type MenuEntryProps = {
  /** Left out in a menu of words only. Such a menu cannot collapse. */
  icon?: IconName;
  label: string;
  /** Belongs to the entry above it. */
  inner?: boolean;
  /** A second line under the label. */
  note?: string;
  /** This is the place the person is at. */
  current?: boolean;
  /** What waits there. `label` is the number with its word. */
  count?: { value: number; label: string };
  /** What goes on there, for example `{ value: 2, label: "2 running" }`. */
  state?: { value: number; label: string; busy?: boolean };
  /** Only the icon; the label shows in a tooltip. */
  collapsed?: boolean;
  /** Makes it a link. Without it, it is a button. */
  href?: string;
  onClick?: () => void;
};

export function MenuEntry({
  icon,
  label,
  inner,
  note,
  current,
  count,
  state,
  collapsed,
  href,
  onClick,
}: MenuEntryProps) {
  const Element = href === undefined ? "button" : "a";
  const entry = (
    <Element
      {...(href === undefined ? { type: "button" as const } : { href })}
      className={cx(
        styles.entry,
        inner && styles.inner,
        collapsed && styles.collapsed,
      )}
      aria-current={current ? "page" : undefined}
      title={collapsed ? undefined : label}
      onClick={onClick}
    >
      {icon && <Icon name={icon} />}
      <span className={cx(styles.text, collapsed && hidden.hidden)}>
        <span className={styles.label}>{label}</span>
        {note && <span className={styles.note}>{note}</span>}
      </span>
      {state && (
        <span className={styles.state} title={state.label}>
          {state.busy && <Spinner />}
          <span aria-hidden="true">{state.value}</span>
          <span className={hidden.hidden}>
            {requireWord(state.label, "MenuEntry")}
          </span>
        </span>
      )}
      {count && (
        <span className={styles.count}>
          <Count count={count.value} label={count.label} waiting />
        </span>
      )}
    </Element>
  );
  return collapsed ? <Tooltip content={label}>{entry}</Tooltip> : entry;
}
