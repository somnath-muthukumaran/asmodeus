import type {
  Decision as Decided,
  Designs,
  Document,
  InboxCard,
  PersonShort,
  Screen,
  Ticket,
} from "@asmodeus/contracts";
import { useState } from "react";
import { useLoaded, useSession } from "../../lib/session.ts";
import { useApps } from "../apps.ts";
import { useParts } from "../context.ts";
import { Accept } from "./Accept.tsx";
import { Budget } from "./Budget.tsx";
import { Conflict, Plain } from "./Plain.tsx";
import { Plan } from "./Plan.tsx";
import { Look, What } from "./Previews.tsx";
import { Questions } from "./Questions.tsx";
import { isOpen, rightsOf } from "./rights.ts";
import type { Ctx, Read } from "./types.ts";

const none: Screen[] = [];

export type DecisionProps = {
  card: InboxCard;
  now: number;
  /** The one a person opened: its answers stay in reach while it is in view. */
  chosen?: boolean;
  /** Without it, asking a question first is not offered. */
  onAskFirst?: (() => void) | undefined;
};

/** One decision with all that is needed to take it. */
export function Decision(props: DecisionProps) {
  const { card } = props;
  const { kind } = card.item;
  const key = card.decision.id;
  if (kind === "ticket") return <OfTicket key={key} {...props} />;
  if (kind === "idea" && card.decision.kind === "look")
    return <OfScreens key={key} {...props} />;
  if (kind === "idea") return <OfItem key={key} {...props} />;
  return <Shown key={key} {...props} />;
}

function OfTicket(props: DecisionProps) {
  const ticket = useLoaded<Ticket>(`/tickets/${props.card.item.id}`, [
    "ticket",
  ]);
  return <OfItem {...props} ticket={ticket.data} />;
}

/** The drawn screens stand on the card about them. */
function OfScreens(props: DecisionProps) {
  const designs = useLoaded<Designs>("/designs", ["screen"]);
  return <OfItem {...props} screens={designs.data?.screens} />;
}

function OfItem(
  props: DecisionProps & {
    ticket?: Ticket | undefined;
    screens?: Screen[] | undefined;
  },
) {
  const { item } = props.card;
  const of = `itemKind=${item.kind}&itemId=${item.id}`;
  const decisions = useLoaded<Decided[]>(`/decisions?${of}`, ["decision"]);
  const documents = useLoaded<Document[]>(`/documents?${of}`, [
    "decision",
    "idea",
    "ticket",
    "stage_run",
  ]);
  return <Shown {...props} decisions={decisions} documents={documents} />;
}

function Shown({
  card,
  now,
  chosen = false,
  onAskFirst,
  decisions,
  documents,
  ticket,
  screens = none,
}: DecisionProps & {
  decisions?: Read<Decided[]>;
  documents?: Read<Document[]>;
  ticket?: Ticket | undefined;
  screens?: Screen[] | undefined;
}) {
  const { me } = useParts();
  const { connection } = useSession();
  const { appOf } = useApps();
  const people = useLoaded<PersonShort[]>("/people", ["person"]).data ?? [];
  const [said, setSaid] = useState<Decided>();

  // The newest of what the card brought, the answer and the list.
  const decision = [
    said,
    decisions?.data?.find((d) => d.id === card.decision.id),
  ].reduce<Decided>(
    (a, b) => (b && b.revision > a.revision ? b : a),
    card.decision,
  );

  const authors = [
    ...[...(documents?.data ?? []), ...screens]
      .filter((d) => decision.versions.some((v) => v.documentId === d.id))
      .flatMap((d) => (d.authorId ? [d.authorId] : [])),
    ...(ticket?.codeAuthorIds ?? []),
  ];
  const { may, standAs } = rightsOf(card, decision, me, authors);

  const ctx: Ctx = {
    card,
    decision,
    people,
    app: appOf(decision.appId || card.item.appId),
    decisions: decisions?.data ?? [],
    documents,
    screens: screens.filter((one) =>
      decision.versions.some((v) => v.documentId === one.id),
    ),
    authors,
    answering:
      isOpen(decision) && (may || !!standAs) && connection.state === "online",
    now,
    chosen,
    ticket,
    onAskFirst,
    answered: setSaid,
    reload: () => {
      decisions?.reload();
      documents?.reload();
    },
  };

  switch (decision.kind) {
    case "what":
      return <What ctx={ctx} />;
    case "look":
      return <Look ctx={ctx} />;
    case "plan_price":
      return <Plan ctx={ctx} />;
    case "accept":
      return <Accept ctx={ctx} />;
    case "budget":
      return <Budget ctx={ctx} />;
    case "conflict":
      // Two agents that see a point in different ways have nothing to join.
      return decision.options?.some((one) => one.key === "repair") ? (
        <Plain ctx={ctx} />
      ) : (
        <Conflict ctx={ctx} />
      );
    case "questions":
      return <Questions ctx={ctx} />;
    default:
      return <Plain ctx={ctx} />;
  }
}
