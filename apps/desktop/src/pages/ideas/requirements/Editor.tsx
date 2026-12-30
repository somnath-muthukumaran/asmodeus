// One section, row by row. What was typed stays on this computer until it is
// saved or thrown away.
import type { Document } from "@asmodeus/contracts";
import { Button, IconButton, TextArea, Written } from "@asmodeus/ui";
import { useState } from "react";
import { ApiError } from "../../../app/api.ts";
import { useDraft } from "../../../lib/drafts.ts";
import { useSession } from "../../../lib/session.ts";
import { plain } from "../../../parts/asking.tsx";
import { useParts } from "../../../parts/context.ts";
import styles from "./Requirements.module.css";
import {
  moved,
  newRow,
  type Row,
  rowsOf,
  type Section,
  sectionsOf,
  withRows,
} from "./text.ts";

const bodyOf = (section: Section) =>
  section.body.map((part) => part.text).join("\n\n");

const add = {
  point: "Add a point",
  line: "Add a line",
  text: "Add a paragraph",
};
const names = { point: "Point", line: "Line", text: "Paragraph" };

const keyed = (rows: Row[]) =>
  rows.map((row, at) => ({ ...row, id: row.id ?? `new-${at}` }));

export function Editor({
  document,
  section,
  onClose,
  onSaved,
}: {
  document: Document;
  section: Section;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { me, done } = useParts();
  const { outbox, connection } = useSession();
  const draft = useDraft(
    me.person.id,
    `document/${document.id}/${section.id}`,
    { from: bodyOf(section), rows: keyed(rowsOf(section)) },
  );
  const { from, rows } = draft.value;
  const [found] = useState(draft.found);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  /** What somebody else saved in this section meanwhile. */
  const [first, setFirst] = useState<{ document: Document; text: string }>();

  const change = (next: Row[]) => draft.change({ from, rows: keyed(next) });
  const leave = () => {
    draft.clear();
    onClose();
  };

  const save = async (into: Document, over = false) => {
    setBusy(true);
    setError(undefined);
    try {
      const own = sectionsOf(into.parts ?? []).find((s) => s.id === section.id);
      const text = own && bodyOf(own);
      if (text !== undefined && text !== from && !over) {
        return setFirst({ document: into, text });
      }
      const content =
        own && withRows(into.content ?? "", into.parts ?? [], own, rows);
      if (content === undefined) {
        return setError(
          "This section is gone. Your text is still here, so you can copy it.",
        );
      }
      await outbox.command(
        "/commands/change-document",
        { documentId: into.id, revision: into.revision, content },
        `The change of “${section.name}”`,
      );
      onSaved();
      leave();
      done(`Saved ${section.name}.`);
    } catch (reason) {
      if (reason instanceof ApiError && reason.code === "conflict") {
        // Another section of theirs and this one fit together.
        const saved = reason.saved as Document;
        if (saved.revision !== into.revision) return await save(saved);
      }
      setError(`${plain(reason)} Your text is still here.`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      className={styles.editor}
      aria-label={`Edit ${section.name}`}
      onSubmit={(event) => {
        event.preventDefault();
        void save(first?.document ?? document, !!first);
      }}
    >
      {found && (
        <p role="status" className={styles.quiet}>
          You wrote this earlier and did not save it.
        </p>
      )}
      {document.state === "signed" && (
        <p className={styles.quiet}>
          v{document.version} is signed. Saving starts v{document.version + 1},
          which needs a new yes.
        </p>
      )}
      {rows.map((row, at) => {
        const name = row.number
          ? `Point ${row.number}`
          : `${names[row.kind]} ${at + 1}`;
        return (
          <div key={row.id} className={styles.edited}>
            {row.number !== undefined && (
              <span className={styles.number} aria-hidden="true">
                {row.number}.
              </span>
            )}
            <span className={styles.field}>
              <TextArea
                label={name}
                hideLabel
                rows={Math.min(12, Math.ceil(row.text.length / 70) + 1)}
                value={row.text}
                readOnly={busy}
                onChange={(event) =>
                  change(
                    rows.map((one, i) =>
                      i === at ? { ...one, text: event.target.value } : one,
                    ),
                  )
                }
              />
            </span>
            <IconButton
              icon="up"
              label={`Move ${name} up`}
              disabled={at === 0}
              onClick={() => change(moved(rows, at, at - 1))}
            />
            <IconButton
              icon="chevron"
              label={`Move ${name} down`}
              disabled={at === rows.length - 1}
              onClick={() => change(moved(rows, at, at + 1))}
            />
            <IconButton
              icon="close"
              label={`Remove ${name}`}
              onClick={() => change(rows.filter((_, i) => i !== at))}
            />
          </div>
        );
      })}
      <span>
        <Button
          onClick={() =>
            draft.change({
              from,
              rows: [
                ...rows,
                {
                  ...newRow(rows, document.lastPoint ?? 0),
                  id: crypto.randomUUID(),
                },
              ],
            })
          }
        >
          {add[newRow(rows, 0).kind]}
        </Button>
      </span>
      {first && (
        <section aria-label="The saved version" className={styles.first}>
          <p role="alert">
            Somebody else saved this section first. Nothing of yours is lost.
          </p>
          <Written text={first.text} />
        </section>
      )}
      {error && <p role="alert">{error}</p>}
      <span className={styles.line}>
        <Button
          type="submit"
          variant="main"
          busy={busy}
          disabled={connection.state !== "online"}
        >
          {first ? "Save my version" : "Save"}
        </Button>
        <Button disabled={busy} onClick={leave}>
          {first ? "Keep the saved version" : "Cancel"}
        </Button>
        {connection.state !== "online" && (
          <span className={styles.quiet}>
            Offline. Your text is kept on this computer.
          </span>
        )}
      </span>
    </form>
  );
}
