import { cx } from "../cx.ts";
import styles from "./Icon.module.css";
import { controlPaths, iconPaths } from "./paths.ts";

const paths = { ...iconPaths, ...controlPaths };

export type IconName = keyof typeof paths;

export type IconProps = {
  name: IconName;
  /** Only for an icon that says something no text beside it says. */
  label?: string;
  className?: string | undefined;
};

export function Icon({ name, label, className }: IconProps) {
  const svg = {
    className: cx(styles.icon, className),
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.6,
    strokeLinecap: "round",
    strokeLinejoin: "round",
    focusable: false,
  } as const;
  const path = <path d={paths[name]} />;
  return label ? (
    <svg {...svg} role="img" aria-label={label}>
      {path}
    </svg>
  ) : (
    <svg {...svg} aria-hidden="true">
      {path}
    </svg>
  );
}
