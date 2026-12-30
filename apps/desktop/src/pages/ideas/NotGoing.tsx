// Ideas that were declined or cancelled. They are kept with the reason.
import { may } from "@asmodeus/contracts";
import { Button, Fold } from "@asmodeus/ui";
import { useState } from "react";
import { useParts } from "../../parts/context.ts";
import { count } from "../tickets/words.ts";
import type { Commands } from "./commands.tsx";
import styles from "./Ideas.module.css";
import type { Item } from "./rows.ts";
import { stateName } from "./words.ts";

export function NotGoing({
  items,
  searching,
  commands,
  onOpen,
}: {
  items: Item[];
  /** A search shows what it found. */
  searching: boolean;
  commands: Commands;
  onOpen: (item: Item) => void;
}) {
  const { me } = useParts();
  const [chosen, setChosen] = useState<boolean>();
  if (!items.length) return null;
  return (
    <section className={styles.off} aria-label="Not going ahead">
      <Fold
        title="Not going ahead"
        line={`${count(items.length, "idea")} · declined or cancelled, with the reason`}
        open={searching || (chosen ?? false)}
        onOpenChange={setChosen}
      >
        <ul className={styles.offRows}>
          {items.map((item) => (
            <li key={item.idea.id} className={styles.offRow}>
              <button
                type="button"
                className={styles.offOpen}
                onClick={() => onOpen(item)}
              >
                <span className={styles.offTitle}>{item.idea.title}</span>
                <span className={styles.quiet}>
                  {item.idea.number} · {stateName(item.idea.state)}
                  {item.why && `: ${item.why}`}
                </span>
              </button>
              {item.idea.state === "declined" && may(me, "start", "on") && (
                <Button
                  aria-label={`Reopen ${item.idea.title}`}
                  busy={commands.busy === item.idea.id}
                  onClick={() => commands.reopen(item.idea)}
                >
                  Reopen
                </Button>
              )}
            </li>
          ))}
        </ul>
      </Fold>
    </section>
  );
}
