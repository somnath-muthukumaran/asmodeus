import type { PersonShort } from "@asmodeus/contracts";
import { Button, Dialog } from "@asmodeus/ui";
import { roleNames } from "../../app/words.ts";
import styles from "./Decision.module.css";

export function PassOn({
  open,
  people,
  onClose,
  onPick,
}: {
  open: boolean;
  people: PersonShort[];
  onClose: () => void;
  onPick: (person: PersonShort) => void;
}) {
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => !next && onClose()}
      title="Pass on to someone"
      description="The card then waits for them."
    >
      <ul className={styles.rules}>
        {people.map((p) => (
          <li key={p.id}>
            <Button onClick={() => onPick(p)}>
              {p.name} · {p.roles.map((role) => roleNames[role]).join(", ")}
            </Button>
          </li>
        ))}
      </ul>
    </Dialog>
  );
}
