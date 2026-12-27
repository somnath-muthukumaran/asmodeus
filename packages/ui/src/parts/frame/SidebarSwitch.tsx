import { DropdownMenu } from "radix-ui";
import { Count } from "../../chip/Count.tsx";
import { cx } from "../../cx.ts";
import { Icon, type IconName } from "../../icon/Icon.tsx";
import { Mark } from "../../mark/Mark.tsx";
import hidden from "../../visually-hidden.module.css";
import styles from "./SidebarSwitch.module.css";

export type SidebarSwitchItem = {
  label: string;
  note?: string;
  /** Letters in a square, or an icon. */
  mark?: string;
  icon?: IconName;
  /** Set where one of several is chosen. */
  current?: boolean;
  /** What waits there, with its word. */
  count?: { value: number; label: string } | undefined;
  onSelect: () => void;
};

export type SidebarSwitchProps = {
  /** What the button is for, read out after the name. */
  action: string;
  name: string;
  note?: string | undefined;
  mark: string;
  collapsed?: boolean;
  groups: { heading?: string; items: SidebarSwitchItem[] }[];
};

/** Says where the person is, and leads to the other places. */
export function SidebarSwitch({
  action,
  name,
  note,
  mark,
  collapsed,
  groups,
}: SidebarSwitchProps) {
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <button
          type="button"
          className={cx(styles.button, collapsed && styles.collapsed)}
          title={collapsed ? name : undefined}
        >
          <Mark text={mark} tone="strong" />
          <span className={cx(styles.text, collapsed && hidden.hidden)}>
            {note && <span className={styles.note}>{note}</span>}{" "}
            <span className={styles.name}>{name}</span>
          </span>
          <span className={hidden.hidden}>. {action}</span>
          {!collapsed && <Icon name="chevron" />}
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          className={styles.menu}
          align="start"
          sideOffset={6}
          collisionPadding={8}
        >
          {groups.map((group, index) => (
            <DropdownMenu.Group
              key={group.heading ?? index}
              aria-label={group.heading}
              className={styles.group}
            >
              {group.heading && (
                <DropdownMenu.Label className={styles.heading}>
                  {group.heading}
                </DropdownMenu.Label>
              )}
              {group.items.map((item, at) => {
                const inside = (
                  <>
                    {item.mark !== undefined && <Mark text={item.mark} />}
                    {item.icon && (
                      <span className={styles.icon}>
                        <Icon name={item.icon} />
                      </span>
                    )}
                    <span className={styles.text}>
                      <span className={styles.label}>{item.label}</span>
                      {item.note && (
                        <span className={styles.note}> {item.note}</span>
                      )}
                    </span>
                    {item.count && item.count.value > 0 && (
                      <Count
                        count={item.count.value}
                        label={item.count.label}
                        waiting
                      />
                    )}
                  </>
                );
                const shared = {
                  className: cx(styles.item, item.current && styles.current),
                  onSelect: item.onSelect,
                };
                // Two apps can have the same name.
                const key = `${at} ${item.label}`;
                return item.current === undefined ? (
                  <DropdownMenu.Item key={key} {...shared}>
                    {inside}
                  </DropdownMenu.Item>
                ) : (
                  <DropdownMenu.CheckboxItem
                    key={key}
                    {...shared}
                    role="menuitemradio"
                    checked={item.current}
                  >
                    {inside}
                  </DropdownMenu.CheckboxItem>
                );
              })}
            </DropdownMenu.Group>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
