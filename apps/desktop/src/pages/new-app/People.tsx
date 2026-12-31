// Who works in the new app. Somebody of them has to be able to approve plans.
import type { PersonShort } from "@asmodeus/contracts";
import { Button, Checkbox, PageState } from "@asmodeus/ui";
import { roleNames } from "../../app/words.ts";
import styles from "./NewApp.module.css";

export function People({
  people,
  me,
  ids,
  error,
  onRetry,
  onChange,
}: {
  people: PersonShort[] | undefined;
  me: string;
  ids: string[];
  error: string | undefined;
  onRetry: () => void;
  onChange: (ids: string[]) => void;
}) {
  if (error) {
    return (
      <PageState
        kind="error"
        text={error}
        action={<Button onClick={onRetry}>Try again</Button>}
      />
    );
  }
  if (!people) return <PageState kind="loading" />;
  return (
    <ul className={styles.list} aria-label="People">
      {people.map((one) => (
        <li key={one.id} className={styles.person}>
          <Checkbox
            label={one.id === me ? `${one.name} (you)` : one.name}
            hint={
              one.id === me
                ? "You are added to apps you create."
                : one.roles.map((role) => roleNames[role]).join(", ")
            }
            checked={ids.includes(one.id)}
            disabled={one.id === me}
            onCheckedChange={(yes) =>
              onChange(
                yes ? [...ids, one.id] : ids.filter((id) => id !== one.id),
              )
            }
          />
        </li>
      ))}
    </ul>
  );
}
