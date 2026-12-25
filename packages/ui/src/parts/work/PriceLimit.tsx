import { Flag } from "../../chip/Status.tsx";
import { NumberField } from "../../field/NumberField.tsx";
import styles from "./PriceLimit.module.css";

export type PriceLimitProps = {
  /** Left out for a person who may not see money. */
  money?: {
    estimate: string;
    limit: number;
    /** Left out when the limit cannot be changed. */
    onLimitChange?: (limit: number) => void;
    spent?: number;
    format: (amount: number) => string;
    /** The unit of the field, for example "€". */
    unit: string;
    step?: number;
    min?: number;
  };
  time?: string;
  estimateLabel?: string;
  limitLabel?: string;
  spentLabel?: string;
  timeLabel?: string;
  nearWord?: string;
  overWord?: string;
};

export function PriceLimit({
  money,
  time,
  estimateLabel = "Estimate",
  limitLabel = "Ask me before it costs more than",
  spentLabel = "Spent so far",
  timeLabel = "Agent time",
  nearWord = "Near the limit",
  overWord = "Over the limit",
}: PriceLimitProps) {
  if (!money && !time) return null;
  const spent = money?.spent;
  const over = money && spent !== undefined && spent > money.limit;
  // Near from four fifths of the limit on.
  const near = money && spent !== undefined && spent >= money.limit * 0.8;
  return (
    <div className={styles.price}>
      {money && (
        <>
          <span className={styles.fact}>
            <span className={styles.label}>{estimateLabel}</span>
            <strong className={styles.estimate}>{money.estimate}</strong>
          </span>
          {money.onLimitChange ? (
            <NumberField
              label={`${limitLabel} (${money.unit})`}
              value={money.limit}
              onValueChange={money.onLimitChange}
              step={money.step ?? 1}
              min={money.min ?? 0}
            />
          ) : (
            <span className={styles.fact}>
              <span className={styles.label}>{limitLabel}</span>
              <span className={styles.value}>{money.format(money.limit)}</span>
            </span>
          )}
          {spent !== undefined && (
            <span className={styles.fact}>
              <span className={styles.label}>{spentLabel}</span>
              <span className={styles.value}>
                {money.format(spent)}{" "}
                {near && (
                  <Flag
                    tone={over ? "bad" : "warn"}
                    word={over ? overWord : nearWord}
                  />
                )}
              </span>
            </span>
          )}
        </>
      )}
      {time && (
        <span className={styles.fact}>
          <span className={styles.label}>{timeLabel}</span>
          <span className={styles.value}>{time}</span>
        </span>
      )}
    </div>
  );
}
