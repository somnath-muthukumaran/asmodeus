import { cx } from "../cx.ts";
import styles from "./Logo.module.css";
import { mark, smallMark, wordmark } from "./shapes.ts";

export type LogoProps = {
  /** What a screen reader says. */
  label: string;
  /**
   * "full" is the mark with the name, "mark" the mark alone, and "small" the
   * mark for 40 px and below.
   */
  variant?: "full" | "mark" | "small";
  className?: string;
};

const fills = [styles.ink, styles.lamp, styles.lid];

export function Logo({ label, variant = "full", className }: LogoProps) {
  const shapes = variant === "small" ? smallMark : mark;
  return (
    <svg
      className={cx(styles.logo, styles[variant], className)}
      viewBox={variant === "full" ? "0 0 435.4 96" : "0 0 92 96"}
      role="img"
      aria-label={label}
      focusable="false"
    >
      {shapes.map((points, at) => (
        <polygon key={points} points={points} className={fills[at]} />
      ))}
      {variant === "full" && (
        <path
          d={wordmark}
          transform="translate(98 83)"
          className={styles.ink}
        />
      )}
    </svg>
  );
}
