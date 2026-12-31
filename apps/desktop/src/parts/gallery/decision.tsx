// The decision card in some of its kinds and states.
import type {
  Decision as Decided,
  DecisionKind,
  InboxCard,
} from "@asmodeus/contracts";
import { ViewSwitch } from "@asmodeus/ui";
import { useState } from "react";
import type { Api } from "../../app/api.ts";
import { connectionOf } from "../../lib/connection.ts";
import type { Outbox } from "../../lib/outbox.ts";
import { type Session, SessionContext } from "../../lib/session.ts";
import { useParts } from "../context.ts";
import { Decision } from "../decision/Decision.tsx";

const states = [
  "open",
  "not ready",
  "stuck",
  "questions",
  "budget",
  "counting",
  "view only",
  "offline",
] as const;
type State = (typeof states)[number];

const never = new Promise<never>(() => {});

function cardOf(state: State, me: string): InboxCard {
  const at = new Date().toISOString();
  const kind: DecisionKind =
    state === "stuck" || state === "questions" || state === "budget"
      ? state
      : "accept";
  const more: Partial<Decided> = {
    ...(state === "not ready" && { notReadyBecause: "one check failed" }),
    ...(state === "stuck" && {
      options: [
        { key: "try_again", text: "Try again" },
        { key: "skip", text: "Skip it" },
      ],
    }),
    ...(state === "questions" && {
      questions: [
        {
          text: "Which bed?",
          answers: ["The sunny one", "The one by the wall"],
        },
        { text: "How many plants?", answers: [] },
      ],
    }),
    ...(state === "budget" && {
      money: { limit: 8, spent: 8, needed: 3, proposed: 11 },
    }),
    ...(state === "counting" && {
      state: "done",
      signatures: [{ personId: me, role: "owner", at }],
      effectiveAt: new Date(Date.now() + 10_000).toISOString(),
    }),
  };
  return {
    item: { kind: "release", id: "bed", title: "The long bed" },
    openedAt: at,
    waitsForIds: state === "view only" ? [] : [me],
    decision: {
      id: state,
      revision: 1,
      createdAt: at,
      updatedAt: at,
      kind,
      itemKind: "release",
      itemId: "bed",
      question: "Should the beans go in the long bed?",
      reason: "They climb the fence.",
      facts: ["The bed is dug", "Seeds are in the shed"],
      versions: [],
      commits: [],
      rule: "one is enough",
      mayDecide: state === "view only" ? ["qa"] : ["owner"],
      signatures: [],
      afterYes: "The beans are planted.",
      afterNo: "The plan comes back with your note.",
      state: "waiting",
      ...more,
    },
  };
}

function world(state: State): Session {
  const api = { request: async () => [] } as unknown as Api;
  return {
    api,
    connection: connectionOf({
      online: state !== "offline",
      server: state !== "offline",
      alone: false,
    }),
    outbox: { command: () => never } as unknown as Outbox,
    listen: () => () => {},
    last: new Map(),
  };
}

export function DecisionStates() {
  const { me } = useParts();
  const [state, setState] = useState<State>("open");
  const [session, setSession] = useState(() => world("open"));
  const [card, setCard] = useState(() => cardOf("open", me.person.id));
  return (
    <section aria-label="Decision card">
      <h2>Decision card</h2>
      <ViewSwitch
        label="State of the card"
        options={states.map((value) => ({ value, label: value }))}
        value={state}
        onValueChange={(next) => {
          setState(next as State);
          setSession(world(next as State));
          setCard(cardOf(next as State, me.person.id));
        }}
      />
      <SessionContext value={session}>
        <Decision key={state} card={card} now={Date.now()} />
      </SessionContext>
    </section>
  );
}
