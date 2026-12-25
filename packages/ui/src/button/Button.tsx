import type { ComponentProps } from "react";
import { cx } from "../cx.ts";
import { Spinner } from "../feedback/Spinner.tsx";
import styles from "./Button.module.css";

export type ButtonProps = ComponentProps<"button"> & {
  variant?: "main" | "normal" | "quiet" | "danger";
  /** Keeps the focus and ignores presses until it is done. */
  busy?: boolean;
};

export function Button({
  variant = "normal",
  busy = false,
  type = "button",
  className,
  onClick,
  children,
  ...props
}: ButtonProps) {
  return (
    <button
      {...props}
      type={type}
      className={cx(styles.button, styles[variant], className)}
      aria-busy={busy || undefined}
      aria-disabled={busy || undefined}
      onClick={(event) => {
        if (busy) event.preventDefault();
        else onClick?.(event);
      }}
    >
      {busy && <Spinner />}
      {children}
    </button>
  );
}
