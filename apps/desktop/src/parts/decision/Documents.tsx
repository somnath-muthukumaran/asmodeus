// The documents a card is about, and reading one of them.
import type { Document } from "@asmodeus/contracts";
import {
  Button,
  DocumentText,
  Loading,
  PreviewBox,
  PreviewRows,
  SidePanel,
} from "@asmodeus/ui";
import { useState } from "react";
import { useLoaded } from "../../lib/session.ts";
import styles from "./Decision.module.css";
import type { Ctx } from "./types.ts";
import { documentNames } from "./words.ts";

/** Those that the card covers, as the card saw them. */
export const coveredBy = ({ decision, documents }: Ctx) =>
  decision.versions.flatMap((v) => {
    const found = documents?.data?.find((d) => d.id === v.documentId);
    return found ? [{ ...found, version: v.version }] : [];
  });

/** False while what the card covers cannot be read. */
export const documentsThere = ({ decision, documents }: Ctx) =>
  !decision.versions.length || !documents || documents.data !== undefined;

const nameOf = (d: Document) => documentNames[d.type] ?? "Document";

export function Documents({ ctx, label }: { ctx: Ctx; label: string }) {
  const [open, setOpen] = useState<Document>();
  const { documents, decision } = ctx;
  if (!decision.versions.length || !documents) return null;
  if (!documents.data) {
    return (
      <PreviewBox label={label} padded>
        {documents.error ? (
          <div className={styles.line}>
            <span role="alert">
              The documents did not come. {documents.error}
            </span>
            <Button onClick={documents.reload}>Try again</Button>
          </div>
        ) : (
          <Loading />
        )}
      </PreviewBox>
    );
  }
  const found = coveredBy(ctx);
  if (!found.length) return null;
  return (
    <>
      <PreviewRows
        label={label}
        rows={found.map((d) => ({
          id: d.id,
          label: nameOf(d),
          value: `v${d.version}`,
          open: { label: "Read the document", onOpen: () => setOpen(d) },
        }))}
      />
      {open && <Reader document={open} onClose={() => setOpen(undefined)} />}
    </>
  );
}

function Reader({
  document,
  onClose,
}: {
  document: Document;
  onClose: () => void;
}) {
  const read = useLoaded<Document>(`/documents/${document.id}`, []);
  return (
    <SidePanel
      open
      onOpenChange={(open) => !open && onClose()}
      title={`${nameOf(document)}, v${read.data?.version ?? document.version}`}
    >
      {read.loading && <Loading />}
      {read.error && <p role="alert">{read.error}</p>}
      {read.data && (
        <DocumentText>
          <p className={styles.written}>{read.data.content}</p>
        </DocumentText>
      )}
    </SidePanel>
  );
}
