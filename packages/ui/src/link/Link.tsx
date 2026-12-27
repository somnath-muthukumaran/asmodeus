import type { ComponentProps } from "react";
import { cx } from "../cx.ts";
import styles from "./Link.module.css";

export type LinkProps = ComponentProps<"a"> & { href: string };

export type LinkButtonProps = ComponentProps<"button">;

/** Looks like a link, and does something on this page. */
export function LinkButton({ className, ...props }: LinkButtonProps) {
  return (
    <button
      type="button"
      {...props}
      className={cx(styles.link, styles.button, className)}
    />
  );
}

export function Link({ className, children, ...props }: LinkProps) {
  return (
    <a {...props} className={cx(styles.link, className)}>
      {children}
    </a>
  );
}
