import { DropdownMenu } from "radix-ui";
import { Button } from "../../button/Button.tsx";
import { Icon } from "../../icon/Icon.tsx";
import styles from "./ViewMenu.module.css";

export type ViewGroup =
  | {
      kind: "one";
      heading: string;
      value: string;
      options: { value: string; label: string }[];
      onValueChange: (value: string) => void;
    }
  | {
      kind: "onOff";
      heading: string;
      options: {
        label: string;
        checked: boolean;
        onCheckedChange: (checked: boolean) => void;
      }[];
    };

export type ViewMenuProps = {
  groups: ViewGroup[];
  label?: string;
  /** The choice that is active, shown on the button. */
  current?: string;
  onWord?: string;
  offWord?: string;
};

/** Choosing keeps the menu open. */
const stay = (event: Event) => event.preventDefault();

export function ViewMenu({
  groups,
  label = "View",
  current,
  onWord = "On",
  offWord = "Off",
}: ViewMenuProps) {
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <Button className={styles.button}>
          <Icon name="settings" />
          {label}
          {current && (
            <span className={styles.current} title={current}>
              · {current}
            </span>
          )}
        </Button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          className={styles.menu}
          align="end"
          sideOffset={6}
          collisionPadding={8}
        >
          {groups.map((group) => (
            <DropdownMenu.Group
              key={group.heading}
              aria-label={group.heading}
              className={styles.group}
            >
              <DropdownMenu.Label className={styles.heading}>
                {group.heading}
              </DropdownMenu.Label>
              {group.kind === "one" ? (
                <DropdownMenu.RadioGroup
                  value={group.value}
                  onValueChange={group.onValueChange}
                >
                  {group.options.map((option) => (
                    <DropdownMenu.RadioItem
                      key={option.value}
                      value={option.value}
                      className={styles.item}
                      onSelect={stay}
                    >
                      <span className={styles.name}>{option.label}</span>
                      <DropdownMenu.ItemIndicator className={styles.mark}>
                        <Icon name="approve" />
                      </DropdownMenu.ItemIndicator>
                    </DropdownMenu.RadioItem>
                  ))}
                </DropdownMenu.RadioGroup>
              ) : (
                group.options.map((option) => (
                  <DropdownMenu.CheckboxItem
                    key={option.label}
                    checked={option.checked}
                    onCheckedChange={option.onCheckedChange}
                    className={styles.item}
                    onSelect={stay}
                  >
                    <span className={styles.name}>{option.label}</span>
                    <span className={styles.state} aria-hidden="true">
                      {option.checked ? onWord : offWord}
                    </span>
                  </DropdownMenu.CheckboxItem>
                ))
              )}
            </DropdownMenu.Group>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
