import { PreviewBox, PreviewRows } from "@asmodeus/ui";
import { useDraft } from "../../lib/drafts.ts";
import { useParts } from "../context.ts";
import { useTechnical } from "../technical.tsx";
import { Card } from "./Card.tsx";
import { coveredBy, Documents, documentsThere } from "./Documents.tsx";
import { Facts } from "./Facts.tsx";
import type { Ctx } from "./types.ts";

const said = [
  { value: "right", label: "Right" },
  { value: "wrong", label: "Not right" },
];

/** What was assumed first, then the documents. */
export function What({ ctx }: { ctx: Ctx }) {
  const { me } = useParts();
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
        loaded: documentsThere(ctx),
        wrong: assumed.filter((text) => marks.value[text] === "wrong"),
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

export function Accept({ ctx }: { ctx: Ctx }) {
  const [technical] = useTechnical();
  const { commits } = ctx.decision;
  return (
    <Card
      ctx={ctx}
      body={{
        show: (
          <>
            {ctx.openIt}
            <Facts ctx={ctx} />
            {technical && commits.length > 0 && (
              <PreviewBox label="Code" padded>
                {commits.map((c) => (
                  <p key={c.repositoryId}>Commit {c.commit.slice(0, 7)}</p>
                ))}
              </PreviewBox>
            )}
          </>
        ),
      }}
    />
  );
}
