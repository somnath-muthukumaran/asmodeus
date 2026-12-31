// What changed, in words for the people who use the app. One line for each
// ticket of the release.
import type { Release, ReleaseNote, Ticket } from "@asmodeus/contracts";
import { Button, LinkButton, PageState, TextArea } from "@asmodeus/ui";
import { useState } from "react";
import { useSession } from "../../../lib/session.ts";
import type { Loaded } from "../../../parts/Asked.tsx";
import { plain } from "../../../parts/asking.tsx";
import { useParts } from "../../../parts/context.ts";
import { later } from "../../home/useRun.ts";
import styles from "./Note.module.css";
import { sectionsOf, textOf, whenOf } from "./words.ts";

/** The words that are being changed, for each ticket. */
export type Draft = Record<string, string>;

export function useCopyNote(release: Release, note: ReleaseNote | undefined) {
  const { done } = useParts();
  return async () => {
    try {
      await navigator.clipboard.writeText(textOf(release, note?.lines ?? []));
      done("Release note copied.");
    } catch {
      done("Could not copy.");
    }
  };
}

export function Note({
  release,
  note,
  tickets,
  app,
  mayPlan,
  closed,
  draft,
  onDraft,
  reload,
}: {
  release: Release;
  note: NonNullable<Loaded<ReleaseNote>>;
  tickets: Ticket[];
  app: string | undefined;
  mayPlan: boolean;
  closed: boolean;
  draft: Draft | undefined;
  onDraft: (draft: Draft | undefined) => void;
  reload: () => void;
}) {
  const { go, done } = useParts();
  const { outbox, connection } = useSession();
  const copy = useCopyNote(release, note.data);
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState("");

  if (note.error) {
    return (
      <PageState
        kind="error"
        text={note.error}
        action={<Button onClick={note.reload}>Try again</Button>}
      />
    );
  }
  if (!note.data) return <PageState kind="loading" />;
  const { lines, wording, failedBecause } = note.data;
  const mayChange = mayPlan && !closed && lines.length > 0;
  const editing = mayChange ? draft : undefined;
  const works = wording === "waiting" || wording === "working";
  const drafts = lines.some((line) => line.writtenBy === "app");

  const send = async (run: () => Promise<unknown>) => {
    setBusy(true);
    setWrong("");
    if (connection.wait) done(later);
    try {
      await run();
      reload();
      return true;
    } catch (error) {
      setWrong(plain(error));
      return false;
    } finally {
      setBusy(false);
    }
  };
  const save = async () => {
    const noteTexts = lines.flatMap(({ ticketId, text }) => {
      const words = editing?.[ticketId]?.trim();
      return words === undefined || words === text
        ? []
        : [{ ticketId, text: words }];
    });
    if (noteTexts.some((one) => !one.text)) {
      setWrong("Each ticket needs a line.");
      return;
    }
    if (noteTexts.length) {
      const saved = await send(() =>
        outbox.change(
          `/releases/${release.id}`,
          { noteTexts, revision: release.revision },
          `The release note of ${release.name}`,
        ),
      );
      if (!saved) return;
      done("Release note saved.");
    }
    onDraft(undefined);
  };
  const letWord = () =>
    void send(() =>
      outbox.command(
        "/commands/word-note",
        { releaseId: release.id },
        `Wording the release note of ${release.name}`,
      ),
    );

  return (
    <section aria-label="Release note" className={styles.note}>
      <div className={styles.top}>
        <p className={styles.quiet} role="status">
          {closed
            ? "Closed with the release."
            : works
              ? "An agent is putting it into plain words."
              : "Written by Asmodeus. It changes when tickets move."}
        </p>
        <span className={styles.buttons}>
          {mayChange && !editing && !works && drafts && (
            <Button busy={busy} onClick={letWord}>
              Put it into plain words
            </Button>
          )}
          {lines.length > 0 && !editing && (
            <Button onClick={() => void copy()}>Copy</Button>
          )}
          {editing ? (
            <>
              <Button onClick={() => onDraft(undefined)}>Cancel</Button>
              <Button variant="main" busy={busy} onClick={() => void save()}>
                Save
              </Button>
            </>
          ) : (
            mayChange && (
              <Button
                onClick={() =>
                  onDraft(
                    Object.fromEntries(
                      lines.map((line) => [line.ticketId, line.text]),
                    ),
                  )
                }
              >
                Edit
              </Button>
            )
          )}
        </span>
      </div>
      {!closed && wording === "failed" && (
        <p className={styles.warn}>No agent could word it. {failedBecause}</p>
      )}
      {wrong && (
        <p className={styles.bad} role="alert">
          {wrong}
        </p>
      )}
      <article className={styles.paper}>
        <header>
          <h2 className={styles.name}>{release.name}</h2>
          <p className={styles.quiet}>{whenOf(release, app, new Date())}</p>
        </header>
        {sectionsOf(lines).map((section) => (
          <div key={section.kind}>
            <h3
              className={`${styles.heading} ${section.kind === "care" ? styles.care : ""}`}
            >
              {section.heading}
            </h3>
            <ul className={styles.lines}>
              {section.lines.map((line) => {
                const ticket = tickets.find((one) => one.id === line.ticketId);
                return (
                  <li key={line.ticketId}>
                    {editing ? (
                      <span className={styles.words}>
                        <TextArea
                          label={`Line for ${ticket?.title ?? "a ticket"}`}
                          hideLabel
                          rows={2}
                          maxLength={500}
                          value={editing[line.ticketId] ?? line.text}
                          onChange={(event) =>
                            onDraft({
                              ...editing,
                              [line.ticketId]: event.target.value,
                            })
                          }
                        />
                      </span>
                    ) : (
                      <span className={styles.words}>{line.text}</span>
                    )}
                    {ticket && (
                      <span className={styles.number}>
                        <LinkButton
                          title={ticket.title}
                          onClick={() =>
                            go(`/tickets/${encodeURIComponent(ticket.number)}`)
                          }
                        >
                          {ticket.number}
                        </LinkButton>
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
        {!lines.length && (
          <p className={styles.empty}>
            The note is written when the release has tickets.
          </p>
        )}
      </article>
    </section>
  );
}
