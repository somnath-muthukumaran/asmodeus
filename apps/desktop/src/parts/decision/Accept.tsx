// Try and accept: what was wanted, then what speaks for it, one line each, and
// apart from that what a person should not miss. The button to look at the result
// stands beside the answers.
import type {
  ChangeRequest,
  CostEstimate,
  SentBackWhy,
  TicketChanges,
  TicketChecks,
} from "@asmodeus/contracts";
import { levelOf } from "@asmodeus/contracts";
import {
  Button,
  Choice,
  Fold,
  LinkButton,
  Loading,
  PreviewBox,
  PreviewRows,
  Status,
  visible,
} from "@asmodeus/ui";
import { useEffect, useRef, useState } from "react";
import { useLoaded } from "../../lib/session.ts";
import {
  count,
  filesOf,
  protectedWords,
  total,
} from "../../pages/tickets/ticket/changes/facts.ts";
import { useChanges } from "../../pages/tickets/ticket/changes/load.ts";
import { stateWords } from "../../pages/tickets/ticket/checks/words.ts";
import { useParts } from "../context.ts";
import { OpenIt } from "../openit/OpenIt.tsx";
import { useTechnical } from "../technical.tsx";
import styles from "./Accept.module.css";
import { Card } from "./Card.tsx";
import { Facts } from "./Facts.tsx";
import { range } from "./money.ts";
import { RuleChanges } from "./RuleChanges.tsx";
import { isOpen } from "./rights.ts";
import { nameOf } from "./state.ts";
import type { Ctx } from "./types.ts";

/** How the card says that there is nothing to look at. */
const unchanged = "Everything should look the same as before.";

const whys = [
  {
    value: "missed",
    label: "Something is missing or wrong",
    lines: ["It goes back to the build, with three new tries."],
  },
  {
    value: "new_wish",
    label: "I want something else as well",
    lines: [
      "It is written into the note first, with a check of its own. Then it is built.",
    ],
  },
];

export function Accept({ ctx }: { ctx: Ctx }) {
  const { card } = ctx;
  if (card.item.kind !== "ticket") {
    return <Card ctx={ctx} body={{ show: <Facts ctx={ctx} /> }} />;
  }
  return <OfTicket ctx={ctx} />;
}

function OfTicket({ ctx }: { ctx: Ctx }) {
  const { card, decision: d } = ctx;
  const { me, go } = useParts();
  const [technical] = useTechnical();
  const id = card.item.id;
  const number = card.item.number ?? ctx.ticket?.number;
  const changesRead = useChanges(id);
  const checksRead = useLoaded<TicketChecks>(`/tickets/${id}/checks`, [
    "ticket",
    "check",
    "job",
    "stage_run",
    "decision",
  ]);
  // Sent back, the work went on. What is known now is not what was seen then.
  const past = d.state === "sent_back";
  // Without an answer of the right shape there is nothing to show yet.
  const changes =
    !past && changesRead.data?.jobs ? changesRead.data : undefined;
  const checks =
    !past && checksRead.data?.checks ? checksRead.data.checks : undefined;
  const [unreal, setUnreal] = useState<string[]>([]);
  const [why, setWhy] = useState<SentBackWhy>("missed");
  const costs = levelOf(me, "costs") !== "off";
  const [priced, setPriced] = useState(false);

  const [opened, setOpened] = useState(false);
  const starter = useRef<() => void>(undefined);

  const open = isOpen(d);
  const toProof = () => go(`/tickets/${number}?tab=checks`);
  const nothingToSee = d.reason === unchanged;
  const wanted = (checks ?? []).map((one) => visible(one.check.text));
  const shown = wanted.slice(0, 3).join(" · ") || visible(card.item.title);

  const comments = changes?.comments.filter((one) => !one.sentAt).length ?? 0;
  const given =
    changes?.findings.filter(
      (one) => one.remark?.kind === "given" && !one.remark.sentAt,
    ).length ?? 0;
  const waiting = [
    comments && count(comments, "comment"),
    given && count(given, "finding"),
  ].filter(Boolean);
  const along = comments + given;

  const reload = () => {
    changesRead.reload();
    checksRead.reload();
    ctx.reload();
  };
  const failed = changesRead.error ?? checksRead.error;

  return (
    <Card
      ctx={ctx}
      body={{
        loaded: !!changes && !!checks,
        unseen:
          nothingToSee || opened
            ? undefined
            : {
                text: "You have not opened it yet. Accept it anyway?",
                word: "Review it first",
                look: () => starter.current?.(),
              },
        back: {
          label:
            why === "missed" ? "What is wrong?" : "What do you want as well?",
          send: { why },
          ready: why === "missed" || !costs || priced,
          before: (
            <>
              <Choice
                label="What is it?"
                options={whys}
                value={why}
                onValueChange={(value) => setWhy(value as SentBackWhy)}
              />
              {why === "new_wish" && costs && (
                <Price ticketId={id} onReady={setPriced} />
              )}
              {along > 0 && (
                <p className={styles.quiet}>
                  {waiting.join(" and ")} {along === 1 ? "goes" : "go"} along.
                </p>
              )}
            </>
          ),
        },
        first:
          nothingToSee || !open
            ? undefined
            : {
                label: "Review and accept",
                onPress: () => starter.current?.(),
              },
        show: (answers) => (
          <>
            {changes?.asked && <Asked ctx={ctx} asked={changes.asked} />}
            {nothingToSee ? (
              <PreviewRows
                label="Nothing to look at"
                rows={[d.reason, ...d.facts].map((text, at) => ({
                  id: String(at),
                  label: text,
                }))}
              />
            ) : (
              open && (
                <div className={answers ? styles.wanted : styles.first}>
                  {!changes?.asked && <p>You wanted: {shown}</p>}
                  <OpenIt
                    ticketId={id}
                    number={number}
                    main
                    onProof={toProof}
                    onNotReal={setUnreal}
                    onSeen={() => setOpened(true)}
                    starter={starter}
                    answers={answers}
                  />
                </div>
              )
            )}
            {!past && failed && (
              <p role="alert" className={styles.line}>
                The proof did not come. {failed}
                <Button onClick={reload}>Try again</Button>
              </p>
            )}
            {!past && !failed && !(changes && checks) && <Loading />}
            {changes && checks && (
              <Evidence
                ctx={ctx}
                changes={changes}
                checks={checks}
                toProof={toProof}
                toChanges={() => go(`/tickets/${number}?tab=changes`)}
              />
            )}
            {changes && (
              <Apart
                ctx={ctx}
                changes={changes}
                unreal={unreal}
                reload={reload}
              />
            )}
            {!nothingToSee && <Facts ctx={ctx} />}
            {technical && d.commits.length > 0 && (
              <PreviewBox label="Commits" padded>
                {d.commits.map((c) => (
                  <p key={c.repositoryId}>Commit {c.commit.slice(0, 7)}</p>
                ))}
              </PreviewBox>
            )}
            {changes && checks && (
              <p className={styles.sum}>{summary(changes, checks)}</p>
            )}
          </>
        ),
      }}
    />
  );
}

/** What a person sent it back with, and what was done about it. */
function Asked({ ctx: { people }, asked }: { ctx: Ctx; asked: ChangeRequest }) {
  const { me } = useParts();
  const { personId, text, along, state, done } = asked;
  const who = nameOf(personId, people, me.person.id);
  const more = count(along.length, "remark");
  const proven = state === "passed" || state === "passed_by_hand";
  return (
    <section className={styles.asked} aria-label="What was asked for">
      <p>
        {who} asked for: <strong>{visible(text)}</strong>
        {along.length > 0 && ` and ${more}`}
      </p>
      {state && (
        <Status
          tone={proven ? "good" : "neutral"}
          word={proven ? "Done" : "Not proven yet"}
        />
      )}
      {done.length > 0 && (
        <ul>
          {done.map((line, at) => (
            <li key={at}>{visible(line)}</li>
          ))}
        </ul>
      )}
    </section>
  );
}

const unanswered = (changes: TicketChanges) =>
  changes.findings.filter((one) => !one.remark).length;

const noAnswer = (n: number) =>
  `${count(n, "finding")} ${n === 1 ? "has" : "have"} no answer`;

function summary(changes: TicketChanges, checks: TicketChecks["checks"]) {
  const passed = checks.filter(
    (one) =>
      one.check.state === "passed" || one.check.state === "passed_by_hand",
  ).length;
  const n = unanswered(changes);
  return [
    `${passed} of ${count(checks.length, "check")} passed`,
    n && noAnswer(n),
  ]
    .filter(Boolean)
    .join(" · ");
}

function Evidence({
  ctx: { people },
  changes,
  checks,
  toProof,
  toChanges,
}: {
  ctx: Ctx;
  changes: TicketChanges;
  checks: TicketChecks["checks"];
  toProof: () => void;
  toChanges: () => void;
}) {
  const { me } = useParts();
  const proven = checks.filter(
    (one) => one.proof.length > 0 || one.check.state === "passed_by_hand",
  ).length;
  const byHand = checks.flatMap(({ check }) =>
    check.state === "passed_by_hand" && check.byHand
      ? [{ check, personId: check.byHand.personId }]
      : [],
  );
  const reviewed = !!changes.summary;
  const reviewers = [
    ...(reviewed ? ["The Reviewer"] : []),
    ...new Set(byHand.map((one) => nameOf(one.personId, people, me.person.id))),
  ];
  const n = unanswered(changes);
  const files = filesOf(changes);
  const sum = total(files);
  return (
    <div>
      <Fold
        title="Proof"
        line={`${proven} of ${count(checks.length, "check")} ${proven === 1 || checks.length === 1 ? "has" : "have"} proof`}
      >
        <PreviewRows
          label="Checks and proof"
          open={{ label: "Open the proof", onOpen: toProof }}
          rows={checks.map(({ check }) => ({
            id: check.id,
            label: visible(check.text),
            state: stateWords[check.state],
          }))}
          emptyText="No checks yet."
        />
      </Fold>
      <Fold
        title="Review"
        line={[
          reviewers.length ? reviewers.join(", ") : "Nobody yet",
          n
            ? noAnswer(n)
            : changes.findings.length
              ? "every finding has an answer"
              : "no findings",
        ].join(" · ")}
      >
        {changes.summary?.lines.map((line, at) => (
          <p key={at}>{visible(line)}</p>
        ))}
        {changes.summary?.outOfDate && (
          <p className={styles.quiet}>The code has changed since.</p>
        )}
        {byHand.map(({ check, personId }) => (
          <p key={check.id}>
            {nameOf(personId, people, me.person.id)} passed “
            {visible(check.text)}” by hand.
          </p>
        ))}
        {!reviewed && <p>The Reviewer has not read this yet.</p>}
      </Fold>
      <Fold
        title="Code"
        line={`${count(files.length, "file")}, +${sum.added} −${sum.deleted}`}
      >
        <LinkButton onClick={toChanges}>Open Changes</LinkButton>
      </Fold>
    </div>
  );
}

/** What is not part of the proof and should still be seen. */
function Apart({
  ctx: { card, decision },
  changes,
  unreal,
  reload,
}: {
  ctx: Ctx;
  changes: TicketChanges;
  /** What was not real when it was opened. */
  unreal: string[];
  reload: () => void;
}) {
  const { me } = useParts();
  const rules = changes.ruleChanges;
  const others = changes.protected.filter(
    (one) =>
      !rules.some(
        (rule) =>
          rule.repositoryId === one.repositoryId &&
          rule.change.path === one.path,
      ),
  );
  return (
    <>
      <RuleChanges
        ticketId={card.item.id}
        all={rules}
        commits={decision.commits}
        may={changes.mayChangeRules && isOpen(decision)}
        reload={reload}
      />
      {others.length > 0 && (
        <PreviewRows
          label="Protected files"
          rows={others.map((one) => ({
            id: `${one.repositoryId}/${one.path}`,
            label: visible(one.path),
            line: protectedWords(one.mayApprove, me.alone),
          }))}
        />
      )}
      {changes.newPackages.length > 0 && (
        <PreviewRows
          label="New packages"
          rows={changes.newPackages.map((one) => ({
            id: `${one.repositoryId}/${one.path}/${one.name}`,
            label: visible(one.name),
            value: visible(one.path),
          }))}
        />
      )}
      {changes.notChecked.length > 0 && (
        <PreviewRows
          label="What nobody checked"
          rows={changes.notChecked.map((text) => ({ id: text, label: text }))}
        />
      )}
      {unreal.map((one) => (
        <p key={one} className={styles.line}>
          {one}
        </p>
      ))}
    </>
  );
}

/** What a new wish will probably cost, said before it is sent. */
function Price({
  ticketId,
  onReady,
}: {
  ticketId: string;
  onReady: (ready: boolean) => void;
}) {
  const [technical] = useTechnical();
  const read = useLoaded<CostEstimate>(
    `/costs/estimate?itemKind=ticket&itemId=${ticketId}&again=true`,
    ["decision", "ticket", "job"],
  );
  useEffect(() => onReady(!read.loading), [read.loading, onReady]);
  if (read.loading) return <Loading text="Working out the price" />;
  const price = read.data?.range;
  const noPrice = read.data?.noPrice ?? [];
  return (
    <>
      <p className={styles.line}>
        Estimate:{" "}
        {price && price.high > 0
          ? range(price.low, price.high)
          : "price not known"}
      </p>
      {noPrice.length > 0 && (
        <p className={styles.quiet}>
          For some of the work the price is not known
          {technical && ` (${noPrice.join(", ")})`}. It is counted as small
          work.
        </p>
      )}
    </>
  );
}
