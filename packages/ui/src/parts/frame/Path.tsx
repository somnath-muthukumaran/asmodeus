import styles from "./Path.module.css";

export type PathStep = {
  label: string;
  href?: string;
  onClick?: () => void;
};

export type PathProps = {
  /** From the top down. The last one is the current page. */
  steps: PathStep[];
  /** Names the breadcrumb for screen readers. */
  label?: string;
};

export function Path({ steps, label = "Path" }: PathProps) {
  return (
    <nav aria-label={label} className={styles.path}>
      <ol className={styles.steps}>
        {steps.map((step, at) => (
          <li key={at} className={styles.step}>
            {at === steps.length - 1 ? (
              <span
                className={styles.current}
                aria-current="page"
                title={step.label}
              >
                {step.label}
              </span>
            ) : step.href === undefined ? (
              <button
                type="button"
                className={styles.link}
                title={step.label}
                onClick={step.onClick}
              >
                {step.label}
              </button>
            ) : (
              <a
                className={styles.link}
                href={step.href}
                title={step.label}
                onClick={step.onClick}
              >
                {step.label}
              </a>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}
