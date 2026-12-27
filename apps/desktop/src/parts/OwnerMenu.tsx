import { type Feature, may, type PersonShort } from "@asmodeus/contracts";
import { Avatar, Button, Icon, PickMenu } from "@asmodeus/ui";
import { roleNames } from "../app/words.ts";
import { plain } from "./asking.tsx";
import { useParts } from "./context.ts";
import styles from "./parts.module.css";

export type OwnerMenuProps = {
  /** What the item belongs to in the table of access. */
  feature: Feature;
  ownerId: string;
  /** How the item is called in a sentence, for example "PAY-131". */
  item: string;
  people: PersonShort[];
  onChange: (ownerId: string) => void | Promise<void>;
  /** Stricter than the standard, which is whoever could then change it. */
  canOwn?: (person: PersonShort) => boolean;
};

/** Who owns an item, and for those who may, the choice of another one. */
export function OwnerMenu({
  feature,
  ownerId,
  item,
  people,
  onChange,
  canOwn,
}: OwnerMenuProps) {
  const { me, done } = useParts();
  if (me.alone) return null;

  const owner = people.find((p) => p.id === ownerId);
  const words = (
    <>
      {owner && (
        <span aria-hidden="true">
          <Avatar name={owner.name} />
        </span>
      )}
      <span className={styles.quiet}>Owner</span> {owner?.name ?? "Nobody"}
    </>
  );
  // Their own they may hand over, those of others with Edit.
  if (!may(me, feature, "edit", ownerId)) {
    return <span className={styles.owner}>{words}</span>;
  }

  const fits =
    canOwn ??
    ((person: PersonShort) =>
      may(
        { alone: false, access: me.access, person },
        feature,
        "edit",
        person.id,
      ));

  const pick = async (next: string) => {
    try {
      await onChange(next);
    } catch (error) {
      done(`Not saved. ${plain(error)}`);
      return;
    }
    const name = people.find((p) => p.id === next)?.name;
    done(`${name} owns ${item} now.`, () => onChange(ownerId));
  };

  return (
    <PickMenu
      title={`Owner of ${item}`}
      filterLabel="Find a person"
      value={ownerId}
      onPick={(next) => void pick(next)}
      options={people
        .filter((p) => p.id === ownerId || (p.status === "active" && fits(p)))
        .map((p) => ({
          value: p.id,
          label: p.id === me.person.id ? `${p.name} (you)` : p.name,
          note: p.roles.map((role) => roleNames[role]).join(", "),
          start: <Avatar name={p.name} />,
        }))}
      trigger={
        <Button variant="quiet">
          {words}
          <Icon name="chevron" />
        </Button>
      }
    />
  );
}
