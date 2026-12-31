import { DropdownMenu } from "radix-ui";
import { Fragment, type ReactElement } from "react";
import { cx } from "../cx.ts";
import { Icon, type IconName } from "../icon/Icon.tsx";
import styles from "./Menu.module.css";

export type MenuItem = {
  label: string;
  note?: string;
  /** Items of a group follow each other. Its name stands above the first. */
  group?: string;
  icon?: IconName;
  danger?: boolean;
  /** One of several values, and whether it is the one that holds. */
  checked?: boolean;
  disabled?: boolean;
  onSelect: () => void;
};

export type MenuProps = {
  /** A button. It opens the menu and gets the focus back. */
  trigger: ReactElement;
  items: MenuItem[];
  align?: "start" | "end";
};

export function Menu({ trigger, items, align = "start" }: MenuProps) {
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>{trigger}</DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          className={styles.menu}
          align={align}
          sideOffset={6}
          collisionPadding={8}
        >
          {items.map((item, i) => (
            <Fragment key={`${i} ${item.label}`}>
              {item.group && item.group !== items[i - 1]?.group && (
                <DropdownMenu.Label className={styles.group}>
                  {item.group}
                </DropdownMenu.Label>
              )}
              <DropdownMenu.Item
                className={cx(styles.item, item.danger && styles.danger)}
                disabled={item.disabled ?? false}
                {...(item.checked !== undefined && {
                  role: "menuitemradio",
                  "aria-checked": item.checked,
                })}
                onSelect={item.onSelect}
              >
                {item.icon && <Icon name={item.icon} />}
                <span className={styles.text}>
                  {item.label}
                  {item.note && (
                    <span className={styles.note}>{item.note}</span>
                  )}
                </span>
                {item.checked && (
                  <Icon name="approve" className={styles.check} />
                )}
              </DropdownMenu.Item>
            </Fragment>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
