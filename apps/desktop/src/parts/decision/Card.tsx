// The card itself: what it asks, who may answer, and what the answers do.
import type { StageKey } from "@asmodeus/contracts";
import { strategyDefaults } from "@asmodeus/contracts";
import {
  Button,
  DecisionCard,
  type MenuItem,
  type ReadyItem,
} from "@asmodeus/ui";
import { useRef, useState } from "react";
import { roleNames } from "../../app/words.ts";
import { useDraft } from "../../lib/drafts.ts";
import { useSession } from "../../lib/session.ts";
import type { DecisionRow } from "../../pages/inbox/rows.ts";
import {
  age,
  decisionName,
  icons,
  whoDecides,
} from "../../pages/inbox/words.ts";
import { useParts } from "../context.ts";
import { Counting, counts, useCountdown } from "./Counting.tsx";
import styles from "./Decision.module.css";
import { coveredBy } from "./Documents.tsx";
import { Form } from "./Form.tsx";
import { PassOn } from "./PassOn.tsx";
import { isOpen, mayTake, rightsOf } from "./rights.ts";
import { nameOf, signersOf, stateOf } from "./state.ts";
import type { Body, Ctx } from "./types.ts";
import { useSending } from "./useSending.ts";
import { WhoDecides } from "./WhoDecides.tsx";
import { kindWords, offerLine, offerNote, stepsOf } from "./words.ts";

/** Which text is asked for, before which answer. */
type Asking = { for: "yes" } | { for: "no" } | { for: "offer"; key: string };

const mainTypes = ["requirements", "brief", "screen_map", "split"];

const stageName = (stage: StageKey) =>
  stage === "map"
    ? "Screen map"
    : stage === "screens"
      ? "Screens"
      : (strategyDefaults.stages.find((s) => s.key === stage)?.name ?? stage);

const at = (time: string) =>
  new Date(time).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });

export function Card({ ctx, body }: { ctx: Ctx; body: Body }) {
  const { card, decision: d, people, authors } = ctx;
  const { me, done } = useParts();
  const { connection } = useSession();
  const id = me.person.id;
  // Files are named when a person has changed them. Then it is about that change.
  const words =
    kindWords[d.kind === "file" && d.facts.length ? "page" : d.kind];
  const { may, standAs, signed, own } = rightsOf(card, d, me, authors);
  const open = isOpen(d);
  const counting = counts(d);
  useCountdown(d);

  const [standing, setStanding] = useState(false);
  const [asking, setAsking] = useState<Asking>();
  const [missing, setMissing] = useState(false);
  const [passing, setPassing] = useState(false);
  const [stage, setStage] = useState<StageKey>();
  const opener = useRef<Element | null>(null);
  const reason = useDraft(id, `decision/${d.id}/reason`, "");
  const note = useDraft(id, `decision/${d.id}/note`, "");
  const { busy, error, send, dialog } = useSending(ctx);

  /** The yes was pressed for something that nobody opened. */
  const [unseen, setUnseen] = useState(false);
  const anyway = useRef(false);

  const answering = may || (standing && !!standAs);
  const needsReason = !!d.notReadyBecause || own;
  const wrong = body.wrong ?? [];
  const seen = { versions: d.versions, commits: d.commits };

  const row: DecisionRow = {
    type: "decision",
    item: card.item,
    card: { ...card, decision: d },
    open,
    counting,
    at: Date.parse(open ? card.openedAt : d.updatedAt),
  };
  const who = { me: id, alone: me.alone, people };
  const line = whoDecides(row, who);

  const ask = (next: Asking) => {
    opener.current = document.activeElement;
    setMissing(false);
    setAsking(next);
    if (next.for === "no") {
      const lines = [
        wrong.length > 0 && `Not right: ${wrong.join(". ")}.`,
        !!body.said?.length && `Comments: ${body.said.join(". ")}.`,
      ].filter((one): one is string => !!one && !note.value.includes(one));
      if (lines.length) {
        note.change([note.value, ...lines].filter(Boolean).join("\n"));
      }
    }
  };
  const cancel = () => {
    setAsking(undefined);
    (opener.current as HTMLElement | null)?.focus();
  };

  const cleared = () => {
    setAsking(undefined);
    reason.clear();
    note.clear();
    body.clear?.();
  };

  /** A yes, or one of the offered answers. */
  const decide = (answer: string, text: string) => {
    const extra = body.send ? body.send() : {};
    if (!extra) return;
    void send(
      "decide",
      {
        answer,
        ...extra,
        ...(text.trim() && { note: text.trim() }),
        ...seen,
      },
      cleared,
    );
  };

  const yes = () => {
    if (wrong.length) return ask({ for: "no" });
    if (body.unseen && !anyway.current) {
      opener.current = document.activeElement;
      return setUnseen(true);
    }
    if (!needsReason) return decide("yes", "");
    if (body.send && !body.send()) return;
    if (asking?.for !== "yes") return ask({ for: "yes" });
    if (!reason.value.trim()) return setMissing(true);
    decide("yes", reason.value);
  };

  const stages = d.backTo ?? [];
  const backTo = stage ?? stages.at(-1);
  const sendBack = () => {
    const text = note.value.trim();
    if (!text) return setMissing(true);
    if (body.back && !body.back.ready) return;
    void send(
      "send-back",
      {
        note: text,
        ...(body.back ? body.back.send : backTo && { stage: backTo }),
        ...seen,
      },
      cleared,
    );
  };

  const offer = d.options?.find(
    (o) => asking?.for === "offer" && o.key === asking.key,
  );

  const form = () => {
    if (!asking || !answering || !open) return null;
    const error = missing ? "Write something first." : undefined;
    const shared = { busy, onCancel: cancel };
    if (asking.for === "no") {
      return (
        <Form
          {...shared}
          title={words.no}
          before={body.back?.before}
          label={
            body.back?.label ?? (d.backTo ? "What should change?" : "Why?")
          }
          value={note.value}
          onValueChange={note.change}
          error={error}
          stages={
            !body.back && stages.length > 1 && backTo
              ? {
                  options: stages.map((value) => ({
                    value,
                    label: stageName(value),
                  })),
                  value: backTo,
                  onValueChange: setStage,
                }
              : undefined
          }
          confirm={{
            label: d.backTo ? "Send back" : words.no,
            onPress: sendBack,
            disabled: body.back?.ready === false,
          }}
        />
      );
    }
    const why = own
      ? "Why is your own work right?"
      : "Why is this fine although something is not ready?";
    return (
      <Form
        {...shared}
        title={offer?.text ?? "A reason"}
        label={
          needsReason
            ? why
            : (offerNote[offer?.key ?? ""] ?? "A hint for the agent")
        }
        value={reason.value}
        onValueChange={reason.change}
        error={error}
        confirm={
          offer && {
            label: `Yes, ${offer.text.charAt(0).toLowerCase()}${offer.text.slice(1)}`,
            onPress: () => {
              if (needsReason && !reason.value.trim()) return setMissing(true);
              decide(offer.key, reason.value);
            },
          }
        }
      />
    );
  };

  const state = stateOf({
    ctx,
    row,
    who,
    line,
    busy,
    offline: connection.state !== "online",
    answering,
    signed,
    standAs,
    onStandIn: () => setStanding(true),
  });

  const ready: ReadyItem[] = d.notReadyBecause
    ? [{ id: "not-ready", reason: d.notReadyBecause }]
    : [];
  const signers = signersOf(card, d, people, id);
  const named = (one: string) => nameOf(one, people, id);

  const others = me.alone ? [] : mayTake(d, people, id, authors);
  const more: MenuItem[] = [
    ...(others.length
      ? [{ label: "Pass on to someone…", onSelect: () => setPassing(true) }]
      : []),
    {
      label: "Remind me tomorrow",
      onSelect: () => {
        const then = new Date();
        then.setDate(then.getDate() + 1);
        then.setHours(9, 0, 0, 0);
        void send("remind", { at: then.toISOString() }, () =>
          done("You are reminded tomorrow at 09:00."),
        );
      },
    },
    ...(ctx.onAskFirst
      ? [{ label: "Ask a question first", onSelect: ctx.onAskFirst }]
      : []),
  ];

  const main = coveredBy(ctx)
    .filter((one) => mainTypes.includes(one.type))
    .sort((a, b) => mainTypes.indexOf(a.type) - mainTypes.indexOf(b.type))[0];
  const steps = stepsOf(d.kind, card.item.kind, ctx.decisions);
  const passed = me.alone ? [] : (d.passedOn ?? []);
  const reminder = d.reminders?.find((r) => r.personId === id);
  const rules = <WhoDecides app={ctx.app} people={people} />;
  const answers = answering && open && !d.options;
  const mine = d.signatures.at(-1)?.personId === id;
  const yesLabel = wrong.length
    ? "Change it first"
    : `${body.yes ?? words.yes}${needsReason ? " with a reason" : ""}`;
  const offered = answers && (body.loaded ?? true);

  return (
    <div className={styles.decision}>
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
      <DecisionCard
        kind={decisionName(row)}
        icon={icons[d.kind]}
        {...(main && { version: `v${main.version}` })}
        since={age(row, ctx.now)}
        {...(steps && { steps })}
        question={d.question}
        reason={d.reason}
        state={state}
        // The form has buttons of its own, and nothing may cover them.
        pinned={ctx.chosen && asking?.for !== "no"}
        {...(open && { ready })}
        {...(!me.alone &&
          signers.length > 0 && {
            signers: {
              people: signers,
              ...(line && { summary: line }),
              children: rules,
            },
          })}
        {...(answering &&
          d.options && {
            offers: d.options.map((o) => ({
              id: o.key,
              label: o.text,
              line: offerLine(o.key, d.options ?? []),
              onChoose: () => ask({ for: "offer", key: o.key }),
            })),
          })}
        {...(answers && {
          ...(body.first && { first: body.first }),
          yes: {
            label: yesLabel,
            after: d.afterYes,
            onPress: yes,
            // What it says yes to has to be there first.
            disabled: !offered,
          },
        })}
        {...(answers &&
          words.no && {
            no: {
              label: words.no,
              after: d.afterNo,
              onPress: () => ask({ for: "no" }),
            },
          })}
        {...(answering && { more })}
      >
        {counting && mine && (
          <Counting
            decision={d}
            busy={busy}
            onUndo={() => void send("take-back", {})}
            onStart={() => void send("start-now", {})}
          />
        )}
        {standing && standAs && open && (
          <p className={styles.quiet}>
            You decide in place of {roleNames[standAs]}. The record says so.
          </p>
        )}
        {passed.map((p) => (
          <p key={p.toId} className={styles.quiet}>
            Passed on by {named(p.byId)} to {named(p.toId)}
          </p>
        ))}
        {open && reminder && (
          <p className={styles.quiet}>
            {reminder.due
              ? "You asked to be reminded of this."
              : `You are reminded on ${at(reminder.at)}.`}
          </p>
        )}
        {typeof body.show === "function"
          ? body.show(
              offered
                ? {
                    yes: { label: yesLabel, onPress: yes },
                    no: words.no
                      ? { label: words.no, onPress: () => ask({ for: "no" }) }
                      : undefined,
                  }
                : undefined,
            )
          : body.show}
        {form()}
        {body.unseen && unseen && answers && (
          <div role="alert" className={styles.unseen}>
            <p>{body.unseen.text}</p>
            <Button
              onClick={() => {
                setUnseen(false);
                body.unseen?.look();
              }}
            >
              {body.unseen.word}
            </Button>
            <Button
              disabled={busy}
              onClick={() => {
                anyway.current = true;
                setUnseen(false);
                // This button is about to go, and the reason comes back to that.
                (opener.current as HTMLElement | null)?.focus();
                yes();
              }}
            >
              Accept anyway
            </Button>
          </div>
        )}
        {(me.alone || !signers.length) && <div>{rules}</div>}
      </DecisionCard>
      <PassOn
        open={passing}
        people={others}
        onClose={() => setPassing(false)}
        onPick={(to) => {
          setPassing(false);
          void send("pass-on", { personId: to.id }, () =>
            done(`Passed to ${to.name}.`),
          );
        }}
      />
      {dialog}
    </div>
  );
}
