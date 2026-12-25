import type { ComponentProps } from "react";
import { cx } from "../cx.ts";
import styles from "./Link.module.css";

export type LinkProps = ComponentProps<"a"> & { href: string };

export function Link({ className, children, ...props }: LinkProps) {
  return (
    <a {...props} className={cx(styles.link, className)}>
      {children}
    </a>
  );
}
