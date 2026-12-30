// What the agents read and wrote, with a reader beside the list.
import type { Document } from "@asmodeus/contracts";
import {
  Button,
  DocumentText,
  EmptyState,
  PageState,
  Written,
} from "@asmodeus/ui";
import { type ReactNode, useState } from "react";
import { useLoaded } from "../../../lib/session.ts";
import { documentNames } from "../../../parts/decision/words.ts";
import styles from "./Ticket.module.css";

export const stateWords = {
  writing: "being written",
  in_review: "in review",
  signed: "signed",
};

export const documentName = (d: Document) =>
  documentNames[d.type] ?? "Document";

export function Documents({
  documents,
  loading,
  error,
  onRetry,
  end,
}: {
  documents: Document[];
  loading: boolean;
  error: string | undefined;
  onRetry: () => void;
  /** Stands below the name, such as a way to its own place. */
  end?: (document: Document) => ReactNode;
}) {
  const [chosen, setChosen] = useState<string>();
  if (error) {
    return (
      <PageState
        kind="error"
        text={error}
        action={<Button onClick={onRetry}>Try again</Button>}
      />
    );
  }
  if (loading) return <PageState kind="loading" />;
  const open = documents.find((d) => d.id === chosen) ?? documents[0];
  if (!open) return <EmptyState title="No documents yet" />;
  return (
    <div className={styles.documents}>
      <h2 className={styles.spoken}>Documents</h2>
      <ul className={styles.list} aria-label="Documents">
        {documents.map((d) => (
          <li key={d.id}>
            <button
              type="button"
              className={styles.entry}
              aria-current={d === open || undefined}
              onClick={() => setChosen(d.id)}
            >
              <strong>{documentName(d)}</strong>
              <span className={styles.quiet}>
                v{d.version} · {stateWords[d.state]}
              </span>
            </button>
          </li>
        ))}
      </ul>
      <Reader key={open.id} document={open} end={end?.(open)} />
    </div>
  );
}

export function Reader({
  document,
  end,
}: {
  document: Document;
  end?: ReactNode;
}) {
  const read = useLoaded<Document>(`/documents/${document.id}`, [
    "document",
    "decision",
  ]);
  return (
    <article className={styles.reader} aria-label={documentName(document)}>
      <p className={styles.quiet}>
        v{document.version} · {stateWords[document.state]}
      </p>
      <h3>{documentName(document)}</h3>
      {end}
      {read.loading && <PageState kind="loading" />}
      {read.error && <p role="alert">{read.error}</p>}
      {read.data && (
        <DocumentText>
          <Written text={read.data.content ?? ""} />
        </DocumentText>
      )}
    </article>
  );
}
