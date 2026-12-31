import { type ReactNode, useId } from "react";
import { Button } from "../../button/Button.tsx";
import { Chip } from "../../chip/Chip.tsx";
import { cx } from "../../cx.ts";
import { Spinner } from "../../feedback/Spinner.tsx";
import { TextArea } from "../../field/TextArea.tsx";
import { Icon, type IconName } from "../../icon/Icon.tsx";
import type { MenuItem } from "../../menu/Menu.tsx";
import { Written } from "../read/Written.tsx";
import { type Answer, Answers } from "./Answers.tsx";
import styles from "./DecisionCard.module.css";
import { GateRow, type GateStep } from "./GateRow.tsx";
import { type Offer, Offers } from "./Offers.tsx";
import { type ReadyItem, ReadyList } from "./ReadyList.tsx";
import { Signers, type SignersProps } from "./Signers.tsx";
import { useAnswered } from "./useAnswered.ts";

const words = {
  signed: "Waiting for others",
  done: "Done",
  sentBack: "Sent back",
  stale: "No longer valid",
  view: "View only",
  offline: "Waiting for a connection",
};

export type DecisionState =
  | { kind: "open" | "busy" }
  | {
      /** "signed": signed, and others still have to. */
      kind: keyof typeof words;
      /** What it means here, for example who can decide. */
      text: string;
      /** In place of the usual word. */
      word?: string;
      /** What changed, for a card that is no longer valid. */
      changes?: string[];
      action?: { label: string; onPress: () => void };
    };

export type DecisionCardProps = {
  /** What kind of decision it is. */
  kind: string;
  icon?: IconName;
  /** For example "v2", when it is about one version of something. */
  version?: string;
  /** For example "waiting 28 min". */
  since?: string;
  steps?: GateStep[];
  question: string;
  reason?: string;
  /** What helps to decide, such as rows or a price. */
  children?: ReactNode;
  ready?: ReadyItem[];
  signers?: SignersProps;
  offers?: Offer[];
  note?: {
    label: string;
    value: string;
    onValueChange: (value: string) => void;
    hint?: string;
    error?: string;
  };
  /** Keeps the answers in reach while this card is in view. For one card. */
  pinned?: boolean;
  /** To look at before the answer, beside the answers. */
  first?: { label: string; onPress: () => void };
  yes?: Answer;
  no?: Answer;
  more?: MenuItem[];
  state?: DecisionState;
  /** Said while busy, when this card does not know which answer it is. */
  workingWord?: string;
};

export function DecisionCard({
  kind,
  icon = "approve",
  version,
  since,
  steps,
  question,
  reason,
  children,
  ready,
  signers,
  offers,
  note,
  pinned = false,
  first,
  yes,
  no,
  more,
  state = { kind: "open" },
  workingWord = "Working",
}: DecisionCardProps) {
  const id = useId();
  const open = state.kind === "open" || state.kind === "busy";
  const offline = state.kind === "offline";
  const answerable = open || offline;
  const { pressed, setPressed, status } = useAnswered(open);
  const working = state.kind === "busy";
  const busy = working ? pressed : undefined;
  // Busy with an answer that was not pressed here: nothing can be pressed.
  const unknown = working && busy === undefined;

  const mark = (which: string, then: () => void) => () => {
    setPressed(which);
    then();
  };
  const answer = (which: string, given: Answer | undefined) =>
    given && { ...given, onPress: mark(which, given.onPress) };

  return (
    <article
      className={cx(styles.card, answerable && styles.waiting)}
      aria-labelledby={id}
      aria-busy={state.kind === "busy" || undefined}
    >
      <div className={styles.body}>
        {steps && <GateRow steps={steps} />}
        <div className={styles.top}>
          <span className={cx(styles.kind, answerable && styles.yours)}>
            <Icon name={icon} />
            {kind}
            {version && <Chip>{version}</Chip>}
          </span>
          {since && <span className={styles.since}>{since}</span>}
        </div>
        <div>
          <h2 id={id} className={styles.question}>
            <Written inline text={question} />
          </h2>
          {reason && (
            <p className={styles.reason}>
              <Written inline text={reason} />
            </p>
          )}
        </div>
        <div
          ref={status}
          role="status"
          tabIndex={-1}
          className={cx(
            "text" in state && cx(styles.banner, styles[state.kind]),
            unknown && styles.working,
          )}
        >
          {unknown && (
            <>
              <Spinner />
              {workingWord}
            </>
          )}
          {"text" in state && (
            <>
              <strong>{state.word ?? words[state.kind]}</strong>
              <span>{state.text}</span>
              {state.changes && (
                <ul className={styles.changes}>
                  {state.changes.map((change) => (
                    <li key={change}>{change}</li>
                  ))}
                </ul>
              )}
              {state.action && (
                <Button onClick={state.action.onPress}>
                  {state.action.label}
                </Button>
              )}
            </>
          )}
        </div>
        {children}
        {ready && ready.length > 0 && <ReadyList items={ready} />}
        {signers && (
          <div className={styles.line}>
            <Signers {...signers} />
          </div>
        )}
        {answerable && offers && (
          <Offers
            offers={offers.map((offer) => ({
              ...offer,
              onChoose: mark(offer.id, offer.onChoose),
            }))}
            disabled={offline || unknown || isAnswer(busy)}
            busy={busy === "yes" || busy === "no" ? undefined : busy}
          />
        )}
        {answerable && note && (
          <TextArea
            label={note.label}
            value={note.value}
            onChange={(event) => note.onValueChange(event.target.value)}
            {...(note.hint && { hint: note.hint })}
            {...(note.error && { error: note.error })}
          />
        )}
      </div>
      {answerable && (yes || no || more) && (
        <Answers
          apart={(lines, buttons) => (
            <>
              {lines && <div className={styles.after}>{lines}</div>}
              <div className={cx(styles.foot, pinned && styles.pinned)}>
                {buttons}
              </div>
            </>
          )}
          first={first}
          yes={answer("yes", yes)}
          no={answer("no", no)}
          more={offline ? undefined : more}
          disabled={offline || (working && !isAnswer(busy))}
          busy={isAnswer(busy) ? busy : undefined}
        />
      )}
    </article>
  );
}

const isAnswer = (which: string | undefined): which is "yes" | "no" =>
  which === "yes" || which === "no";
