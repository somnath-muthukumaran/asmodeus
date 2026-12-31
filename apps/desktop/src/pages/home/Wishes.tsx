// How a message was understood. Each wish is a card, and nothing is made before
// its yes.
import {
  type AppShort,
  type Chat,
  type Message,
  may,
} from "@asmodeus/contracts";
import { Button, WishCard, WishCards, type WishChoice } from "@asmodeus/ui";
import { useEffect, useRef, useState } from "react";
import { notSeen } from "../../app/words.ts";
import { useSession } from "../../lib/session.ts";
import { useParts } from "../../parts/context.ts";
import { useFirstWork } from "../../parts/first-work/FirstWork.tsx";
import { AgentAtWork, IdeaAtWork } from "./AgentAtWork.tsx";
import styles from "./Home.module.css";
import { later, useRun } from "./useRun.ts";
import {
  capital,
  decider,
  type Far,
  fars,
  isTicket,
  kindWords,
  next,
  price,
  risky,
  urgent,
  type Wish,
  type WishAnswer,
  type WishKind,
  yesLine,
} from "./wishWords.ts";

type Answer = Omit<WishAnswer, "commandId" | "wish">;

type Seen = {
  chat: Chat;
  app: AppShort | undefined;
  /** Somebody else's chat: everything is read, nothing is pressed. */
  own: boolean;
  /** The name of the person the chat belongs to. */
  by: string;
};

export function Wishes({
  message,
  reload,
  ...seen
}: Seen & { message: Message; reload: () => void }) {
  const { outbox } = useSession();
  // What the server said to the last press, until the list is loaded again.
  const [saved, setSaved] = useState<Message>();
  const shown = saved && saved.revision > message.revision ? saved : message;
  const all = shown.wishes ?? [];
  /** The wish that was a question, until its card has the focus. */
  const turned = useRef<number>(undefined);
  const questions = !!shown.nothingChanged;
  const cards = all
    .map((wish, at) => ({ wish, at }))
    .filter(({ wish }) => !(questions && wish.state === "answered"));

  const answer = async (at: number, body: Answer) => {
    try {
      setSaved(
        await outbox.command<Message>(
          `/messages/${message.id}/wish`,
          { wish: at, ...body },
          "Your answer",
        ),
      );
    } catch (reason) {
      // Somebody may have answered it elsewhere.
      reload();
      throw reason;
    }
  };

  return (
    <div className={styles.under}>
      {questions && <p className={styles.note}>Nothing was changed.</p>}
      {questions &&
        seen.own &&
        all.map(
          (wish, at) =>
            wish.state === "answered" && (
              <ReadAs
                key={at}
                wish={wish}
                send={(kind) => {
                  turned.current = at;
                  return answer(at, { answer: "read_as", kind });
                }}
              />
            ),
        )}
      {cards.length > 0 && (
        <WishCards>
          {cards.map(({ wish, at }) => (
            <Card
              key={at}
              {...seen}
              wish={wish}
              turned={turned.current === at}
              send={(body) => answer(at, body)}
            />
          ))}
        </WishCards>
      )}
    </div>
  );
}

/** An answered question can still be read as work. */
function ReadAs({
  wish,
  send,
}: {
  wish: Wish;
  send: (kind: WishKind) => Promise<void>;
}) {
  const { busy, refused, waits, run } = useRun();
  const button = (label: string, kind: WishKind) => (
    <Button busy={busy} onClick={() => run(() => send(kind))}>
      {label}
    </Button>
  );
  return (
    <div className={styles.apps}>
      {button("It is something to change", "clear_change")}
      {!wish.risks.length && button("It is a small fix", "quick_fix")}
      {waits && <span role="status">{later}</span>}
      {refused && (
        <span role="alert" className={styles.refused}>
          {refused}
        </span>
      )}
    </div>
  );
}

function Card({
  wish,
  send,
  turned,
  chat,
  app,
  own,
  by,
}: Seen & {
  wish: Wish;
  /** It comes from a button that is gone, so it takes the focus. */
  turned: boolean;
  send: (body: Answer) => Promise<void>;
}) {
  const { me, go } = useParts();
  const { busy, refused, waits, run } = useRun();
  const first = useFirstWork();
  const [far, setFar] = useState<Far>("all");
  const [place, setPlace] = useState<string>();
  const box = useRef<HTMLDivElement>(null);
  const pressed = useRef(false);
  const { kind } = wish;

  const comes = useRef(turned);
  useEffect(() => {
    if (comes.current) box.current?.focus();
  }, []);

  // Read another way, the card is shown anew and its buttons are others.
  useEffect(() => {
    if (!kind || !pressed.current) return;
    pressed.current = false;
    const active = document.activeElement;
    if (!active || active === document.body) box.current?.focus();
  }, [kind]);

  const answer = (body: Answer) => {
    pressed.current = true;
    run(() => send(body));
  };

  const ticket = isTicket(kind);
  const feature = ticket ? "tickets" : "ideas";
  const page = wish.itemKind === "idea" ? "Ideas" : "Tickets";
  const sees = may(me, feature, "view");
  const starts = may(me, "start", "on");
  const open = wish.state === "open";
  const placed = !!chat.appId;
  const offered = open && placed && sees;

  const ways = fars(kind);
  const until = ways.some((w) => w.value === far) ? far : "all";
  const places = ticket ? (wish.places ?? []) : [];
  const placeId = place ?? wish.placeId ?? places[0]?.id;
  const howFar =
    !open || !placed || !sees
      ? undefined
      : ways.length
        ? {
            options: ways,
            value: until,
            onValueChange: (value: string) => setFar(value as Far),
          }
        : places.length && placeId
          ? {
              label: "Where?",
              options: places.map((p) => ({ value: p.id, label: p.name })),
              value: placeId,
              onValueChange: (value: string) => setPlace(value),
            }
          : undefined;

  const read = (label: string, as: WishKind, after: string): WishChoice => ({
    label,
    after,
    onPress: () => answer({ answer: "read_as", kind: as }),
  });
  const small = !wish.risks.length;
  const others: WishChoice[] = [
    ...(kind === "quick_fix"
      ? [
          read(
            "It is a missing feature",
            "clear_change",
            "It is planned and split into tickets instead.",
          ),
        ]
      : []),
    ...(kind === "exact" || kind === "batch"
      ? [
          read(
            "It is an idea",
            "idea",
            "It starts with a brief and requirements instead.",
          ),
        ]
      : []),
    ...((kind === "clear_change" || kind === "idea") && small
      ? [
          read(
            "It is a small change",
            "quick_fix",
            "One ticket. No brief, no requirements.",
          ),
        ]
      : []),
  ];
  const more = [
    read("It is only a question", "question", next.question),
    { label: "No, throw it away", onPress: () => answer({ answer: "no" }) },
  ];
  const yes: WishChoice = {
    label: starts ? "Yes, do it" : `Send to ${decider(kind, app)}`,
    after: starts
      ? kind === "idea"
        ? "The Shaper starts now and asks its questions here."
        : "The work starts now. Nothing is in main before somebody tried it."
      : `It goes to ${ticket ? "Tickets" : "Ideas"}. ${capital(decider(kind, app))} decides when it starts.`,
    onPress: () => {
      pressed.current = true;
      run(async () => {
        // A yes that only sends it on starts nothing.
        if (starts && !(await first.ready(chat.appId))) return;
        await send({
          answer: "yes",
          ...(until !== "all" && { until }),
          ...(places.length && placeId ? { placeId } : {}),
        });
      });
    },
  };
  if (!ticket && starts) yes.label = "Yes, start";

  const text = [
    next[kind],
    wish.urgent && urgent,
    wish.risks.length > 0 && risky(wish.risks),
    open &&
      wish.question &&
      `Not sure yet: ${wish.question}${own ? " Write the answer in the box below." : ""}`,
    open && placed && !sees && notSeen(me.access, ticket ? "Tickets" : "Ideas"),
  ]
    .filter(Boolean)
    .join(" ");

  const amount = price(wish);
  const decides = me.alone
    ? "It waits for a yes."
    : `${capital(decider(kind, app))} decides when it starts.`;
  const line = until === "all" ? yesLine(wish, me.alone) : undefined;
  const made = wish.itemNumber;
  const mayOpen = may(me, page === "Ideas" ? "ideas" : "tickets", "view");

  // What is said once there is nothing to press.
  const closed =
    wish.state === "thrown"
      ? { state: "thrown" as const }
      : wish.state === "started"
        ? {
            state: "started" as const,
            startedWord: made ?? "Started",
            stateText: `started by ${own ? "you" : by} in ${app?.name ?? "its app"}`,
          }
        : wish.state === "sent"
          ? {
              state: "started" as const,
              startedWord: made ?? "Sent",
              // Of an idea it is said below, for as long as it holds.
              stateText: `is in ${page}.${me.alone || !ticket ? "" : ` ${decides}`}`,
            }
          : wish.state === "answered"
            ? {
                state: "started" as const,
                startedWord: "Question",
                stateText: "It is answered below.",
              }
            : !own
              ? {
                  state: "started" as const,
                  startedWord: "Open",
                  stateText: `Only ${by} can answer this.`,
                }
              : undefined;

  return (
    <div ref={box} tabIndex={-1} className={styles.wish}>
      <WishCard
        kind={kindWords[kind]}
        title={wish.understood}
        text={text}
        {...(amount && { price: amount })}
        {...(until !== "all"
          ? { priceLine: "stops there, goes on when you want" }
          : line && { priceLine: line })}
        {...(howFar && { howFar })}
        {...(offered && { yes })}
        others={others}
        more={more}
        {...(closed ?? { state: busy ? "busy" : "open" })}
        {...(made &&
          mayOpen && {
            action: {
              label: `Open ${made}`,
              onPress: () => go(`/${page.toLowerCase()}/${made}`),
            },
          })}
      />
      {waits && (
        <p role="status" className={styles.note}>
          {later}
        </p>
      )}
      {refused && (
        <p role="alert" className={styles.refused}>
          {refused}
        </p>
      )}
      {wish.itemKind === "ticket" &&
        wish.itemId &&
        may(me, "tickets", "view") && <AgentAtWork id={wish.itemId} />}
      {wish.itemKind === "idea" && wish.itemId && mayOpen && (
        <IdeaAtWork id={wish.itemId} decides={decides} />
      )}
      {first.dialog}
    </div>
  );
}
