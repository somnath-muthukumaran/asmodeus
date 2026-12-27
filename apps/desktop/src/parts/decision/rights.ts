// Who may answer a card, from what the server says.
import type {
  Decision,
  InboxCard,
  Me,
  PersonShort,
  Role,
} from "@asmodeus/contracts";

export const isOpen = (d: Decision) =>
  d.state === "waiting" || d.state === "signed_by_one";

export const signedBy = (d: Decision, person: string) =>
  d.signatures.some((s) => s.personId === person);

/** When each role signs, those that have not. */
export const openRoles = (d: Decision) =>
  d.rule === "each role signs"
    ? d.mayDecide.filter((role) => !d.signatures.some((s) => s.role === role))
    : d.mayDecide;

export function rightsOf(
  card: InboxCard,
  d: Decision,
  me: Me,
  authors: string[],
) {
  const id = me.person.id;
  const signed = signedBy(d, id);
  // After an own answer the list of those waited for may be older.
  const waits =
    card.waitsForIds.includes(id) &&
    (!signed || card.decision.revision >= d.revision);
  const passed = !signed && !!d.passedOn?.some((p) => p.byId === id);
  const may = isOpen(d) && (me.alone || waits || passed);
  const author = authors.includes(id);
  const standAs: Role | undefined =
    !may &&
    !me.alone &&
    isOpen(d) &&
    !signed &&
    !author &&
    me.person.roles.includes("owner")
      ? openRoles(d)[0]
      : undefined;
  return { may, standAs, signed, own: !me.alone && author };
}

/** Who else may answer it. */
export function mayTake(
  d: Decision,
  people: readonly PersonShort[],
  me: string,
  authors: string[],
) {
  const roles = openRoles(d);
  return people.filter(
    (p) =>
      p.status === "active" &&
      p.id !== me &&
      !signedBy(d, p.id) &&
      !authors.includes(p.id) &&
      p.roles.some((role) => role === "owner" || roles.includes(role)),
  );
}
