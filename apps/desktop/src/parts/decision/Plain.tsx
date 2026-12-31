import { Button } from "@asmodeus/ui";
import { conflictPage } from "../../pages/tickets/ticket/changes/conflict/words.ts";
import { useParts } from "../context.ts";
import { useTechnical } from "../technical.tsx";
import { Card } from "./Card.tsx";
import { Facts } from "./Facts.tsx";
import { isOpen } from "./rights.ts";
import type { Ctx } from "./types.ts";

/** Two changes of the same code. Both versions are on a page of their own. */
export function Conflict({ ctx }: { ctx: Ctx }) {
  const { address, go } = useParts();
  const [technical] = useTechnical();
  const page = conflictPage(ctx.card.item.number ?? ctx.card.item.id);
  const show = (
    <>
      {technical && <Facts ctx={ctx} />}
      {isOpen(ctx.decision) && address !== page && (
        <div>
          <Button onClick={() => go(page)}>See the conflict</Button>
        </div>
      )}
    </>
  );
  return <Card ctx={ctx} body={{ show }} />;
}

/** The kinds that need no more than their facts. */
export function Plain({ ctx }: { ctx: Ctx }) {
  return <Card ctx={ctx} body={{ show: <Facts ctx={ctx} /> }} />;
}
