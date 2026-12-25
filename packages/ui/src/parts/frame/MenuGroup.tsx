import { Children, isValidElement, type ReactNode, useId } from "react";
import { cx } from "../../cx.ts";
import hidden from "../../visually-hidden.module.css";
import styles from "./MenuGroup.module.css";

export type MenuGroupProps = {
  heading?: string;
  /** The heading is still read out. */
  collapsed?: boolean;
  /** Menu entries. */
  children?: ReactNode;
};

export function MenuGroup({ heading, collapsed, children }: MenuGroupProps) {
  const id = useId();
  return (
    <div className={styles.group}>
      {heading && (
        <h2 id={id} className={cx(styles.heading, collapsed && hidden.hidden)}>
          {heading}
        </h2>
      )}
      <ul className={styles.entries} aria-labelledby={heading ? id : undefined}>
        {Children.toArray(children).map((child) => (
          <li key={isValidElement(child) ? child.key : String(child)}>
            {child}
          </li>
        ))}
      </ul>
    </div>
  );
}
