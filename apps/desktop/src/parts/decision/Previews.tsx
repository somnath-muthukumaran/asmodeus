import type { Document, DocumentComment } from "@asmodeus/contracts";
import { PreviewRows } from "@asmodeus/ui";
import { useDraft } from "../../lib/drafts.ts";
import { useLoaded } from "../../lib/session.ts";
import { useParts } from "../context.ts";
import { Card } from "./Card.tsx";
import { coveredBy, Documents, documentsThere } from "./Documents.tsx";
import { Facts } from "./Facts.tsx";
import type { Ctx } from "./types.ts";
import { markOf } from "./words.ts";

const said = [
  { value: "right", label: "Right" },
  { value: "wrong", label: "Not right" },
];

/** What was assumed first, then the documents. */
export function What({ ctx }: { ctx: Ctx }) {
  const text = coveredBy(ctx).find((d) => d.type === "requirements");
  return text ? (
    <WithComments key={text.id} ctx={ctx} id={text.id} />
  ) : (
    <Assumed ctx={ctx} comments={[]} />
  );
}

function WithComments({ ctx, id }: { ctx: Ctx; id: string }) {
  const comments = useLoaded<DocumentComment[]>(`/documents/${id}/comments`, [
    "document_comment",
    "document",
  ]);
  // The list has no room for what is worked out only when one text is read.
  const text = useLoaded<Document>(`/documents/${id}`, ["document", "ticket"]);
  return (
    <Assumed
      ctx={ctx}
      affects={text.data?.affects}
      comments={(comments.data ?? []).filter(
        (one) => !one.resolvedAt && !one.outdated,
      )}
      loaded={comments.data !== undefined}
    />
  );
}

function Assumed({
  ctx,
  affects,
  comments,
  loaded = true,
}: {
  ctx: Ctx;
  /** Tickets that a yes marks as out of date. */
  affects?: Document["affects"] | undefined;
  /** The open ones about the text. */
  comments: DocumentComment[];
  loaded?: boolean;
}) {
  const { me } = useParts();
  const marked = comments.filter((one) => one.notRight);
  const marks = useDraft<Record<string, string>>(
    me.person.id,
    `decision/${ctx.decision.id}/assumed`,
    {},
  );
  const assumed = [
    ...new Set(
      coveredBy(ctx)
        .flatMap((d) => d.facts)
        .filter((f) => f.trust === "assumed")
        .map((f) => f.text),
    ),
  ];
  return (
    <Card
      ctx={ctx}
      body={{
        loaded: loaded && documentsThere(ctx),
        wrong: [
          ...assumed.filter((text) => marks.value[text] === "wrong"),
          ...marked.map(markOf),
        ],
        said: comments.filter((one) => !one.notRight).map(markOf),
        clear: marks.clear,
        show: (
          <>
            {assumed.length > 0 && (
              <PreviewRows
                label="What was assumed"
                rows={assumed.map((text) => ({
                  id: text,
                  label: text,
                  choice: {
                    options: said,
                    value: marks.value[text],
                    disabled: !ctx.answering,
                    onChange: (value) =>
                      marks.change({ ...marks.value, [text]: value }),
                  },
                }))}
              />
            )}
            {marked.length > 0 && (
              <PreviewRows
                label="Not like this"
                rows={marked.map((one) => ({
                  id: one.id,
                  label: one.words,
                  line: one.text,
                }))}
              />
            )}
            {!!affects?.length && (
              <PreviewRows
                label="A yes marks these tickets as out of date"
                rows={affects.map((one) => ({
                  id: one.id,
                  label: `${one.number} ${one.title}`,
                  line: `${one.changes.join(". ")}. Then people decide: redo it, or keep it.`,
                }))}
              />
            )}
            <Documents ctx={ctx} label="What was written" />
            <Facts ctx={ctx} />
          </>
        ),
      }}
    />
  );
}

export function Look({ ctx }: { ctx: Ctx }) {
  return (
    <Card
      ctx={ctx}
      body={{
        loaded: documentsThere(ctx),
        show: (
          <>
            <Documents ctx={ctx} label="Menu and screens" />
            <Facts ctx={ctx} />
          </>
        ),
      }}
    />
  );
}
