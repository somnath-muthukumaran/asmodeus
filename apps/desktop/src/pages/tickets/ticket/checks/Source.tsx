// The place that a check comes from: the point of the requirements, or the note.
import type { CheckWithProof, Document } from "@asmodeus/contracts";
import { Button, PageState, visible, Written } from "@asmodeus/ui";
import { useLoaded } from "../../../../lib/session.ts";
import { documentNames } from "../../../../parts/decision/words.ts";
import { FormDialog } from "../../../../parts/FormDialog.tsx";
import styles from "./Checks.module.css";

export function sourceName({ check, from }: CheckWithProof) {
  const name = from && documentNames[from.type];
  if (!name) return undefined;
  const of = `From the ${name.toLowerCase()}`;
  return check.point ? `${of}: point ${check.point}` : of;
}

export function Source({
  one,
  onClose,
}: {
  one: CheckWithProof & { from: NonNullable<CheckWithProof["from"]> };
  onClose: () => void;
}) {
  const { from, check } = one;
  const read = useLoaded<Document>(`/documents/${from.documentId}`, [
    "document",
  ]);
  const points = read.data?.points;
  return (
    <FormDialog
      title={`${documentNames[from.type] ?? "Document"} · v${from.version}`}
      onClose={onClose}
    >
      {() => (
        <>
          {read.loading && <PageState kind="loading" />}
          {read.error && (
            <PageState
              kind="error"
              text={read.error}
              action={<Button onClick={read.reload}>Try again</Button>}
            />
          )}
          {check.point && points?.length ? (
            <ul className={styles.points}>
              {points.map((point) => {
                const here = point.number === check.point;
                return (
                  <li
                    key={point.number}
                    aria-current={here || undefined}
                    ref={here ? bring : undefined}
                  >
                    <span className={styles.quiet}>{point.number}</span>
                    <span>{visible(point.text)}</span>
                  </li>
                );
              })}
            </ul>
          ) : (
            read.data && <Written text={read.data.content ?? ""} />
          )}
        </>
      )}
    </FormDialog>
  );
}

const bring = (element: HTMLElement | null) =>
  element?.scrollIntoView?.({ block: "center" });
