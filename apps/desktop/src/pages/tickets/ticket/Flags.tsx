import { Flag } from "@asmodeus/ui";
import type { Target, TicketFlag } from "./facts.ts";
import styles from "./Ticket.module.css";

/** Each flag says why in its words, and leads to what clears it. */
export function Flags({
  flags,
  onFlag,
}: {
  flags: TicketFlag[];
  onFlag: (to: Target) => void;
}) {
  if (!flags.length) return null;
  return (
    <ul className={styles.flags} aria-label="Flags">
      {flags.map(({ to, goes, ...flag }) => (
        <li key={flag.word}>
          <button
            type="button"
            className={styles.flag}
            title={goes}
            aria-label={`${flag.word}. ${goes}`}
            onClick={() => onFlag(to)}
          >
            <Flag {...flag} />
          </button>
        </li>
      ))}
    </ul>
  );
}
