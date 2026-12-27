import { NumberField, Progress } from "@asmodeus/ui";
import { useDraft } from "../../lib/drafts.ts";
import { useParts } from "../context.ts";
import { Card } from "./Card.tsx";
import styles from "./Decision.module.css";
import { Facts } from "./Facts.tsx";
import { dollars } from "./money.ts";
import type { Ctx } from "./types.ts";

/** How much is used, what is still needed, and the new limit. */
export function Budget({ ctx }: { ctx: Ctx }) {
  const { me } = useParts();
  const { money, id } = ctx.decision;
  const draft = useDraft<number | null>(
    me.person.id,
    `decision/${id}/limit`,
    null,
  );
  // Without the right to see costs the server sends no amounts.
  if (!money) return <Card ctx={ctx} body={{ show: <Facts ctx={ctx} /> }} />;

  const limit = ctx.decision.limit ?? draft.value ?? money.proposed;
  return (
    <Card
      ctx={ctx}
      body={{
        yes: `Add ${dollars(Number((limit - money.limit).toFixed(2)))}`,
        send: () => ({ limit }),
        clear: draft.clear,
        show: (
          <>
            <Progress
              label="Budget"
              value={money.spent}
              max={money.limit}
              valueText={`${dollars(money.spent)} of ${dollars(money.limit)} used`}
            />
            <p className={styles.quiet}>
              About {dollars(money.needed)} more is needed to finish.
            </p>
            {ctx.answering && (
              <NumberField
                label="New limit ($)"
                value={limit}
                onValueChange={draft.change}
                min={Math.floor(money.limit) + 1}
              />
            )}
            <Facts ctx={ctx} />
          </>
        ),
      }}
    />
  );
}
