// The ticket and main have changed the same place. Both versions stand beside each
// other, and below them the result. An agent fits them together after a yes, or a
// person does it here. Types and tests run before a result by hand is taken.
import type {
  CommandAnswer,
  ConflictFile,
  InboxCard,
  PersonShort,
  Ticket,
  TicketConflict,
} from "@asmodeus/contracts";
import {
  Button,
  ChangeLines,
  Flag,
  LinkButton,
  PickMenu,
  Status,
  TextArea,
  ViewSwitch,
  visible,
} from "@asmodeus/ui";
import { useEffect, useRef, useState } from "react";
import { rolesInText } from "../../../../../app/words.ts";
import { useSession } from "../../../../../lib/session.ts";
import { plain } from "../../../../../parts/asking.tsx";
import { useParts } from "../../../../../parts/context.ts";
import {
  AnswerConflict,
  type ConflictAnswer,
} from "../../../../../parts/decision/AnswerConflict.tsx";
import { rightsOf } from "../../../../../parts/decision/rights.ts";
import { nameOf } from "../../../../../parts/decision/state.ts";
import { useTechnical } from "../../../../../parts/technical.tsx";
import { Time } from "../../../../../parts/time.tsx";
import { capital } from "../../../../home/wishWords.ts";
import { count } from "../facts.ts";
import styles from "./Conflict.module.css";
import {
  type Draft,
  isMarked,
  joined,
  type Side,
  sideOf,
  start,
  textOf,
} from "./words.ts";

const sides: { value: Side; label: string }[] = [
  { value: "both", label: "Keep both" },
  { value: "ticket", label: "Only this ticket" },
  { value: "main", label: "Only the merged one" },
];

const drops: Partial<Record<Side, string>> = {
  ticket: "This drops what was merged into main at the same places.",
  main: "This drops what the ticket did at the same places.",
};

export function Conflict({
  ticket,
  found,
  conflict,
  card,
  people,
  path,
  onPath,
  onBack,
  reload,
}: {
  ticket: Ticket;
  found: TicketConflict;
  conflict: NonNullable<TicketConflict["conflict"]>;
  /** The decision about it. Missing for a moment while it is read. */
  card: InboxCard | undefined;
  people: PersonShort[];
  path: string | undefined;
  onPath: (path: string) => void;
  onBack: () => void;
  reload: () => void;
}) {
  const { me } = useParts();
  const { connection } = useSession();
  const [technical, setTechnical] = useTechnical();
  const title = useRef<HTMLHeadingElement>(null);
  // The button that led here is gone.
  useEffect(() => title.current?.focus(), []);
  const { files } = conflict;
  const file = files.find((one) => one.path === path) ?? files[0];
  const decision = card?.decision;
  const rights =
    card && rightsOf(card, card.decision, me, ticket.codeAuthorIds);
  const may = !!rights && (rights.may || !!rights.standAs);
  const offers = (key: string) =>
    decision?.options?.some((one) => one.key === key) ?? false;
  const away = connection.state !== "online";
  const [asking, setAsking] = useState<ConflictAnswer>();
  if (!file) return null;
  const closed = files.find((one) => one.notShown);
  const reserved = files.some((one) => one.reserved);

  return (
    <section aria-label="Merge conflict" className={styles.page}>
      <div className={styles.intro}>
        <div className={styles.line}>
          <Flag tone="bad" word="Merge conflict" />
          {technical && files.length === 1 && (
            <span className={styles.path}>{visible(file.path)}</span>
          )}
          {technical && files.length > 1 && (
            <PickMenu
              title="File"
              value={file.path}
              onPick={onPath}
              options={files.map((one) => ({
                value: one.path,
                label: visible(one.path),
              }))}
              trigger={<Button>{visible(file.path)}</Button>}
            />
          )}
          <LinkButton onClick={onBack}>Back to the summary</LinkButton>
        </div>
        <h2 ref={title} tabIndex={-1} className={styles.title}>
          This ticket and main changed the same code
        </h2>
        <p>
          {files.length === 1
            ? "While this ticket was built, another change of the same lines was merged."
            : `While this ticket was built, other changes of the same lines were merged, in ${count(files.length, "file")}.`}{" "}
          Nothing of the ticket is in main yet.
        </p>
        <p className={styles.next}>
          {reserved
            ? "No agent may change a file with rules or a protected one. Settle it by hand."
            : "Somebody has to say what should hold. The Builder does not decide it alone."}
        </p>
      </div>
      {may ? (
        <div className={styles.line}>
          {offers("builder") && (
            <Button disabled={away} onClick={() => setAsking("builder")}>
              Let the Builder fix it
            </Button>
          )}
          {technical
            ? offers("builder") &&
              !closed && (
                <span className={styles.quiet}>
                  or settle it yourself below
                </span>
              )
            : !closed && (
                <LinkButton onClick={() => setTechnical(true)}>
                  Settle it yourself
                </LinkButton>
              )}
        </div>
      ) : (
        decision && (
          <p className={styles.quiet}>
            {capital(rolesInText(decision.mayDecide))} settles this. It is in
            their Inbox.
          </p>
        )
      )}
      {technical && (
        <Versions
          key={conflict.main}
          found={found}
          files={files}
          file={file}
          may={may && !away}
          closed={closed}
          decisionId={found.decisionId}
          ticketId={ticket.id}
          checkedBy={(id) => nameOf(id, people, me.person.id)}
          onUse={() => setAsking("hand")}
          reload={reload}
        />
      )}
      {card && asking && (
        <AnswerConflict
          card={card}
          what={asking}
          onClose={() => setAsking(undefined)}
          onDone={onBack}
          reload={reload}
        />
      )}
    </section>
  );
}

const differs = { added: "Differs", removed: "Removed", same: "Same" };

function Versions({
  found,
  files,
  file,
  may,
  closed,
  decisionId,
  ticketId,
  checkedBy,
  onUse,
  reload,
}: {
  found: TicketConflict;
  files: ConflictFile[];
  file: ConflictFile;
  may: boolean;
  /** A file that cannot be settled here, so that none can. */
  closed: ConflictFile | undefined;
  decisionId: string | undefined;
  ticketId: string;
  checkedBy: (id: string) => string;
  onUse: () => void;
  reload: () => void;
}) {
  const { me } = useParts();
  const { outbox } = useSession();
  const { check, mayCheck } = found;
  // What was checked last is there again when somebody comes back.
  const [drafts, setDrafts] = useState<Record<string, Draft>>(() =>
    Object.fromEntries(
      files.flatMap((one) => {
        const text = check?.files.find((c) => c.path === one.path)?.text;
        if (text === undefined || text === textOf(one)) return [];
        const side = sides.find((s) => textOf(one, { side: s.value }) === text);
        return [
          [one.path, side ? { side: side.value } : { side: "both", text }],
        ];
      }),
    ),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const draft = drafts[file.path] ?? start;
  const text = textOf(file, draft);
  const all = files.map((one) => ({
    path: one.path,
    text: textOf(one, drafts[one.path]),
  }));
  const set = (next: Draft) => {
    setError(undefined);
    setDrafts({ ...drafts, [file.path]: next });
  };
  const marked = all.filter((one) => isMarked(one.text));
  const same =
    !!check &&
    all.every((one) =>
      check.files.some((c) => c.path === one.path && c.text === one.text),
    );
  const running = check?.state === "running";
  const passed = same && check.state === "passed";

  const press = async () => {
    if (passed) return onUse();
    setBusy(true);
    setError(undefined);
    try {
      await outbox.command<CommandAnswer>(
        "/commands/check-conflict",
        { ticketId, decisionId, files: all },
        "The check of your result",
      );
    } catch (reason) {
      setError(plain(reason));
    } finally {
      setBusy(false);
      reload();
    }
  };

  if (file.notShown !== undefined) {
    return (
      <p className={styles.quiet}>
        {file.notShown} It cannot be settled by hand here.
      </p>
    );
  }
  const { ticket = "", main = "" } = file;
  return (
    <>
      <div className={styles.sides}>
        <div className={styles.side}>
          <h3 className={styles.name}>
            This ticket <span className={styles.quiet}>not merged</span>
          </h3>
          <ChangeLines
            single
            label="As this ticket has it"
            lines={sideOf(ticket, main)}
            words={differs}
          />
        </div>
        <div className={styles.side}>
          <h3 className={styles.name}>
            Main{" "}
            <span className={styles.quiet}>
              already merged
              {file.changedAt && (
                <>
                  {" · "}
                  <Time at={file.changedAt} />
                </>
              )}
            </span>
          </h3>
          <ChangeLines
            single
            label="As main has it"
            lines={sideOf(main, ticket)}
            words={differs}
          />
        </div>
      </div>
      {closed ? (
        <p className={styles.quiet}>
          “{visible(closed.path)}” cannot be settled by hand here.{" "}
          {closed.notShown}
        </p>
      ) : (
        <div className={styles.result}>
          <div className={styles.line}>
            <strong>Result</strong>
            <ViewSwitch
              label="Result"
              options={sides}
              value={draft.text === undefined ? draft.side : ""}
              disabled={!may}
              onValueChange={(side) => set({ side: side as Side })}
            />
            {draft.text !== undefined && (
              <span className={styles.quiet}>
                Edited by hand.{" "}
                <LinkButton onClick={() => set(start)}>Start over</LinkButton>
              </span>
            )}
            {may && (
              <span className={styles.end}>
                <Button
                  variant="main"
                  busy={busy || (same && running)}
                  disabled={
                    !passed &&
                    (!mayCheck ||
                      marked.length > 0 ||
                      all.some((one) => !one.text.trim()))
                  }
                  onClick={() => void press()}
                >
                  {passed
                    ? "Use this result"
                    : same && running
                      ? "Checking"
                      : same
                        ? "Check again"
                        : "Check this result"}
                </Button>
              </span>
            )}
          </div>
          {draft.text === undefined && drops[draft.side] && (
            <p className={styles.warn}>{drops[draft.side]}</p>
          )}
          {marked.length > 0 && (
            <p className={styles.warn}>
              Conflict marks are still in the file
              {files.length > 1 &&
                `: ${marked.map((one) => visible(one.path)).join(", ")}`}
              .
            </p>
          )}
          {error && (
            <p className={styles.error} role="alert">
              {error}
            </p>
          )}
          <div role="status" className={styles.check}>
            {same && check && <Checked check={check} />}
            {!same && running && (
              <p>
                {checkedBy(check.personId) === "You"
                  ? "An earlier result is being checked."
                  : `A result of ${checkedBy(check.personId)} is being checked.`}{" "}
                Wait for it first.
              </p>
            )}
            {same && check && check.personId !== me.person.id && (
              <p>Written by {checkedBy(check.personId)}.</p>
            )}
          </div>
          <TextArea
            code
            label={`Result${files.length > 1 ? ` of ${visible(file.path)}` : ""}`}
            hideLabel
            rows={Math.min(40, Math.max(8, text.split("\n").length + 1))}
            value={text}
            readOnly={!may}
            onChange={({ target }) =>
              set(
                target.value === joined(file.merged ?? "", draft.side)
                  ? { side: draft.side }
                  : { side: draft.side, text: target.value },
              )
            }
          />
        </div>
      )}
    </>
  );
}

function Checked({ check }: { check: NonNullable<TicketConflict["check"]> }) {
  if (check.state === "running") {
    return <p>Checking types and tests with this result</p>;
  }
  const { run } = check;
  const failed = check.state === "failed";
  const log = failed && (run?.failure?.happened ?? "");
  return (
    <>
      <span className={styles.line}>
        <Status
          tone={failed ? "bad" : "good"}
          word={failed ? "Failed" : "Passed"}
        />
        <strong>Types and tests</strong>
        {run?.outcome === "not_run" && (
          <span>{run.reason ?? "There is nothing to run."}</span>
        )}
      </span>
      {log && <pre className={styles.log}>{visible(log)}</pre>}
      {failed && (
        <p>
          Nothing is saved. Change the text and check again, or let the Builder
          fix it.
        </p>
      )}
    </>
  );
}
