import { useId } from "react";
import styles from "./Offers.module.css";

export type Offer = {
  id: string;
  label: string;
  /** What happens after choosing it. */
  line: string;
  onChoose: () => void;
};

export type OffersProps = {
  offers: Offer[];
  label?: string;
  disabled?: boolean;
  /** The one that is being carried out. */
  busy?: string | undefined;
};

export function Offers({
  offers,
  label = "Other answers",
  disabled,
  busy,
}: OffersProps) {
  const id = useId();
  return (
    <ul className={styles.offers} aria-label={label}>
      {offers.map((offer) => (
        <li key={offer.id} className={styles.entry}>
          <button
            type="button"
            className={styles.offer}
            aria-labelledby={`${id}-${offer.id}-label`}
            aria-describedby={`${id}-${offer.id}-line`}
            aria-busy={busy === offer.id || undefined}
            aria-disabled={busy !== undefined || undefined}
            disabled={disabled}
            onClick={() => {
              if (busy === undefined) offer.onChoose();
            }}
          >
            <span id={`${id}-${offer.id}-label`} className={styles.label}>
              {offer.label}
            </span>
            <span id={`${id}-${offer.id}-line`} className={styles.line}>
              {offer.line}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}
