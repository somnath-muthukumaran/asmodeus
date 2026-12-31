import type { PersonShort } from "@asmodeus/contracts";
import { Avatar, Button, Icon, PickMenu } from "@asmodeus/ui";
import { roleNames } from "../../../app/words.ts";
import styles from "../Settings.module.css";

type One = Pick<PersonShort, "id" | "name" | "roles">;

/** A field that holds one person of a list. */
export function PersonPick({
  label,
  people,
  value,
  onPick,
}: {
  label: string;
  people: readonly One[];
  value: string | undefined;
  onPick: (id: string) => void;
}) {
  const chosen = people.find((one) => one.id === value);
  const role = (one: One) => one.roles.map((r) => roleNames[r]).join(", ");
  return (
    <div className={styles.part}>
      <span className={styles.heading}>{label}</span>
      <div>
        <PickMenu
          title={label}
          filterLabel="Find a person"
          value={value}
          onPick={onPick}
          options={people.map((one) => ({
            value: one.id,
            label: one.name,
            note: role(one),
            start: <Avatar name={one.name} />,
          }))}
          trigger={
            <Button
              aria-label={`${label}: ${chosen ? chosen.name : "choose"}`}
              disabled={!people.length}
            >
              {chosen ? `${chosen.name} · ${role(chosen)}` : "Choose a person"}
              <Icon name="chevron" />
            </Button>
          }
        />
      </div>
    </div>
  );
}
