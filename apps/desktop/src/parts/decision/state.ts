// In which state the card stands, and who has signed it.
import type {
  Decision,
  InboxCard,
  PersonShort,
  Role,
} from "@asmodeus/contracts";
import { type DecisionState, type Signer, visible } from "@asmodeus/ui";
import { roleNames } from "../../app/words.ts";
import type { DecisionRow } from "../../pages/inbox/rows.ts";
import { answered, type Names } from "../../pages/inbox/words.ts";
import { isOpen, openRoles } from "./rights.ts";
import type { Ctx } from "./types.ts";
import { documentNames } from "./words.ts";

export const nameOf = (id: string, people: PersonShort[], me: string) =>
  id === me ? "You" : (people.find((p) => p.id === id)?.name ?? "Somebody");

export function stateOf({
  ctx: { decision: d, documents },
  row,
  who,
  line,
  busy,
  offline,
  answering,
  signed,
  standAs,
  onStandIn,
}: {
  ctx: Ctx;
  row: DecisionRow;
  who: Names;
  /** Who decides, in words. */
  line: string;
  busy: boolean;
  offline: boolean;
  answering: boolean;
  signed: boolean;
  standAs: Role | undefined;
  onStandIn: () => void;
}): DecisionState {
  if (d.state === "void" || d.state === "taken_back") {
    const changes = d.versions.flatMap((v) => {
      const now = documents?.data?.find((one) => one.id === v.documentId);
      if (!now || now.version <= v.version) return [];
      const name = documentNames[now.type] ?? "A document";
      return [`${name} is now v${now.version}`];
    });
    return {
      kind: "stale",
      text: "Something this covers has changed or was removed.",
      ...(changes.length && { changes }),
    };
  }
  if (!isOpen(d)) {
    // Of several ways, the one that was chosen, with what was said to it.
    const chosen = d.options?.find((one) => one.key === d.answer);
    const note = d.signatures.at(-1)?.note;
    const after = chosen
      ? `Chosen: ${chosen.text}.${note ? ` “${visible(note)}”` : ""}`
      : d.state === "done"
        ? d.afterYes
        : d.afterNo;
    return {
      kind: d.state === "sent_back" ? "sentBack" : "done",
      text: `${answered(row, who)}. ${after}`,
    };
  }
  if (offline) {
    return {
      kind: "offline",
      text: "You can read this. An answer needs the connection.",
    };
  }
  if (busy) return { kind: "busy" };
  if (answering) return { kind: "open" };
  if (signed) return { kind: "signed", text: line || "You signed." };
  return {
    kind: "view",
    text: line || "Somebody else decides this.",
    ...(standAs && {
      action: {
        label: `Decide as ${roleNames[standAs]}`,
        onPress: onStandIn,
      },
    }),
  };
}

export function signersOf(
  card: InboxCard,
  d: Decision,
  people: PersonShort[],
  me: string,
): Signer[] {
  // "You" keeps the initials and the colour of the person.
  const named = (id: string) => {
    const person = people.find((p) => p.id === id)?.name;
    return { name: nameOf(id, people, me), ...(person && { person }) };
  };
  const signed = d.signatures.map((s) => ({
    id: `${s.personId}:${s.role}`,
    ...named(s.personId),
    role: roleNames[s.role],
    state: s.standingInFor ? ("stoodIn" as const) : ("signed" as const),
    // In the middle of a line "You" is not a name.
    word: s.standingInFor
      ? `signed for ${s.standingInFor === me ? "you" : nameOf(s.standingInFor, people, me)}`
      : "signed",
  }));
  const waiting = (isOpen(d) ? card.waitsForIds : []).flatMap((id) => {
    if (d.signatures.some((s) => s.personId === id)) return [];
    const roles = people.find((p) => p.id === id)?.roles;
    const role =
      openRoles(d).find((r) => roles?.includes(r)) ?? openRoles(d)[0];
    return [
      {
        id,
        ...named(id),
        ...(role && { role: roleNames[role] }),
        state: "waits" as const,
        word: "has not signed yet",
      },
    ];
  });
  return [...signed, ...waiting];
}
