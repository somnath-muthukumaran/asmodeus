import type { Document, DocumentComment } from "@asmodeus/contracts";
import { PreviewRows, ScreenPictures } from "@asmodeus/ui";
import type { ReactNode } from "react";
import { useDraft } from "../../lib/drafts.ts";
import { useLoaded, useSession } from "../../lib/session.ts";
import { stateWords } from "../../pages/designs/rows.ts";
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
    <WithComments id={text.id}>
      {(comments, loaded) => (
        <Affecting ctx={ctx} id={text.id} comments={comments} loaded={loaded} />
      )}
    </WithComments>
  ) : (
    <Assumed ctx={ctx} comments={[]} />
  );
}

/** With the open comments about a document. */
function WithComments({
  id,
  children,
}: {
  id: string;
  children: (comments: DocumentComment[], loaded: boolean) => ReactNode;
}) {
  const { data } = useLoaded<DocumentComment[]>(`/documents/${id}/comments`, [
    "document_comment",
    "document",
  ]);
  return children(
    (data ?? []).filter((one) => !one.resolvedAt && !one.outdated),
    data !== undefined,
  );
}

function Affecting(
  props: Omit<Parameters<typeof Assumed>[0], "affects"> & { id: string },
) {
  // The list has no room for what is worked out only when one text is read.
  const text = useLoaded<Document>(`/documents/${props.id}`, [
    "document",
    "ticket",
  ]);
  return <Assumed {...props} affects={text.data?.affects} />;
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

/** What the screens look like, each a way to see it large. */
function Screens({ ctx: { screens } }: { ctx: Ctx }) {
  const { go } = useParts();
  const { api } = useSession();
  if (!screens.length) return null;
  return (
    <ScreenPictures
      label="Key screens"
      empty="No file yet"
      pictures={screens.map((one) => {
        const file = one.files.main ?? one.files.empty;
        return {
          id: one.id,
          name: one.name,
          address: file?.address && api.at(file.address),
          state: stateWords[one.state],
        };
      })}
      onOpen={(id) => go(`/designs/workspace?file=${id}`)}
    />
  );
}

export function Look({ ctx }: { ctx: Ctx }) {
  const map = coveredBy(ctx).find((d) => d.type === "screen_map");
  const card = (comments: DocumentComment[], loaded: boolean) => (
    <Card
      ctx={ctx}
      body={{
        loaded: loaded && documentsThere(ctx),
        said: comments.map(markOf),
        show: (
          <>
            <Documents ctx={ctx} label="Menu and screens" />
            <Screens ctx={ctx} />
            <Facts ctx={ctx} />
          </>
        ),
      }}
    />
  );
  return map ? <WithComments id={map.id}>{card}</WithComments> : card([], true);
}
