import type { ComponentProps } from "react";
import { cx } from "../cx.ts";
import { Icon, type IconName } from "../icon/Icon.tsx";
import styles from "./IconButton.module.css";

export type IconButtonProps = Omit<ComponentProps<"button">, "children"> & {
  icon: IconName;
  /** What the button does, read out in place of the icon. */
  label: string;
};

export function IconButton({
  icon,
  label,
  type = "button",
  className,
  ...props
}: IconButtonProps) {
  return (
    <button
      {...props}
      type={type}
      className={cx(styles.iconButton, className)}
      aria-label={label}
    >
      <Icon name={icon} />
    </button>
  );
}
