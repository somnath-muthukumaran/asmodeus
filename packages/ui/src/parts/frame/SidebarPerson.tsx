import { Avatar } from "../../avatar/Avatar.tsx";
import { cx } from "../../cx.ts";
import { Icon } from "../../icon/Icon.tsx";
import { Menu, type MenuItem } from "../../menu/Menu.tsx";
import hidden from "../../visually-hidden.module.css";
import styles from "./SidebarPerson.module.css";

export type SidebarPersonProps = {
  name: string;
  /** The line below the name. */
  note?: string | undefined;
  /** Only the avatar; the name is still read out. */
  collapsed?: boolean;
  /** What the menu of the person holds. */
  items: MenuItem[];
};

export function SidebarPerson({
  name,
  note,
  collapsed,
  items,
}: SidebarPersonProps) {
  return (
    <Menu
      items={items}
      trigger={
        <button
          type="button"
          className={cx(styles.person, collapsed && styles.collapsed)}
          title={collapsed ? name : undefined}
        >
          {/* The name is written beside it, so the avatar says nothing. */}
          <span aria-hidden="true">
            <Avatar name={name} />
          </span>
          <span className={cx(styles.text, collapsed && hidden.hidden)}>
            <span className={styles.name}>{name}</span>
            {note && <span className={styles.note}>{note}</span>}
          </span>
          {!collapsed && <Icon name="chevron" />}
        </button>
      }
    />
  );
}
