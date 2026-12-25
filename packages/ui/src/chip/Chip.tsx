import type { ReactNode } from "react";
import { IconButton } from "../button/IconButton.tsx";
import { cx } from "../cx.ts";
import styles from "./Chip.module.css";

export type ChipProps = {
  children: ReactNode;
  onRemove?: () => void;
  /** Read out for the remove button, for example "Remove report.pdf". */
  removeLabel?: string;
};

export function Chip({
  children,
  onRemove,
  removeLabel = "Remove",
}: ChipProps) {
  return (
    <span className={cx(styles.chip, onRemove && styles.removable)}>
      {children}
      {onRemove && (
        <IconButton icon="close" label={removeLabel} onClick={onRemove} />
      )}
    </span>
  );
}
