import { type ReactNode, useId } from "react";
import { Button } from "../../button/Button.tsx";
import { Flag } from "../../chip/Status.tsx";
import type { Tone } from "../../chip/tone.ts";
import { cx } from "../../cx.ts";
import styles from "./RunView.module.css";

export type RunAction = {
  id: string;
  label: string;
  onPress: () => void;
  danger?: boolean;
  disabled?: boolean;
  busy?: boolean;
};

export type RunCheckpoint = {
  id: string;
  time: string;
  text: string;
  current?: boolean;
};

export type RunViewProps = {
  title: string;
  state: { tone: Tone; word: string };
  /** Below the title, for example where it runs. */
  line?: ReactNode;
  actions?: RunAction[];
  facts?: { label: string; value: string }[];
  checkpoints: RunCheckpoint[];
  checkpointsLabel?: string;
  currentWord?: string;
  emptyText?: string;
  children?: ReactNode;
};

export function RunView({
  title,
  state,
  line,
  actions,
  facts,
  checkpoints,
  checkpointsLabel = "Checkpoints",
  currentWord = "Now",
  emptyText = "No checkpoints yet",
  children,
}: RunViewProps) {
  const id = useId();
  return (
    <section className={styles.run} aria-labelledby={id}>
      <div className={styles.head}>
        <Flag {...state} />
        <h2 id={id} className={styles.title}>
          {title}
        </h2>
        {line && <div className={styles.line}>{line}</div>}
        {actions && actions.length > 0 && (
          <div className={styles.actions}>
            {actions.map((action) => (
              <Button
                key={action.id}
                variant={action.danger ? "danger" : "normal"}
                disabled={action.disabled}
                busy={action.busy ?? false}
                onClick={action.onPress}
              >
                {action.label}
              </Button>
            ))}
          </div>
        )}
      </div>
      {facts && facts.length > 0 && (
        <dl className={styles.facts}>
          {facts.map((fact) => (
            <div key={fact.label} className={styles.fact}>
              <dt className={styles.name}>{fact.label}</dt>
              <dd className={styles.value}>{fact.value}</dd>
            </div>
          ))}
        </dl>
      )}
      <h3 className={styles.heading}>{checkpointsLabel}</h3>
      {checkpoints.length === 0 ? (
        <p className={styles.line}>{emptyText}</p>
      ) : (
        <ol className={styles.checkpoints} aria-label={checkpointsLabel}>
          {checkpoints.map((point) => (
            <li
              key={point.id}
              className={cx(styles.point, point.current && styles.current)}
              aria-current={point.current ? "step" : undefined}
            >
              <span className={styles.time}>{point.time}</span>
              <span className={styles.text}>
                {point.text}
                {point.current && (
                  <>
                    {" "}
                    <Flag tone="info" word={currentWord} />
                  </>
                )}
              </span>
            </li>
          ))}
        </ol>
      )}
      {children}
    </section>
  );
}
