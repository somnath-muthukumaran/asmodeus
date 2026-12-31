// The price of the plan, its tickets, and which of them a person tries.
import {
  type CostEstimate,
  levelOf,
  type Ticket,
  type TriesChoice,
} from "@asmodeus/contracts";
import {
  Button,
  Loading,
  PreviewRows,
  PriceLimit,
  ViewSwitch,
} from "@asmodeus/ui";
import { useDraft } from "../../lib/drafts.ts";
import { useLoaded } from "../../lib/session.ts";
import { coverageOf, pointsOf } from "../../pages/ideas/split/rows.ts";
import { useParts } from "../context.ts";
import { partWords } from "../promote/Promote.tsx";
import { useStrategies } from "../strategies.ts";
import { useTechnical } from "../technical.tsx";
import { Card } from "./Card.tsx";
import styles from "./Decision.module.css";
import { Documents, documentsThere } from "./Documents.tsx";
import { Facts } from "./Facts.tsx";
import { dollars, range as rangeOf } from "./money.ts";
import { isOpen } from "./rights.ts";
import type { Ctx } from "./types.ts";

const tries: { value: TriesChoice; label: string; line: string }[] = [
  {
    value: "every",
    label: "Every ticket",
    line: "The safest way. A ticket goes into main only after somebody tried it.",
  },
  {
    value: "risky_and_last",
    label: "The risky ones and the last",
    line: "Those wait for you. The others go into main when all tests and reviews are fine.",
  },
  {
    value: "risky",
    label: "Only the risky ones",
    line: "What touches money, sign-in or data waits. The others go into main on their own.",
  },
];

const merged = ["ready_to_release", "released"];

function rowsOf(all: Ticket[]) {
  return all
    .filter((t) => t.state !== "cancelled")
    .sort((a, b) => a.number.localeCompare(b.number, "en", { numeric: true }))
    .map((t) => {
      const waits = t.needsIds.flatMap((id) => {
        const needed = all.find((other) => other.id === id);
        return needed && !merged.includes(needed.state) ? [needed.title] : [];
      });
      const word =
        t.state === "waiting_for_screens"
          ? "Waits for screens"
          : waits.length
            ? `Waits for ${waits.join(", ")}`
            : "Starts now";
      return {
        id: t.id,
        label: t.title,
        ...(t.fromPrototype && {
          line: [
            partWords[t.fromPrototype],
            t.range && rangeOf(t.range.low, t.range.high),
          ]
            .filter(Boolean)
            .join(" · "),
        }),
        state: {
          tone:
            word === "Starts now" ? ("good" as const) : ("neutral" as const),
          word,
        },
      };
    });
}

/** A first limit to accept: the high end, on the next five. */
const proposed = (high: number) => Math.ceil(high / 5) * 5;

export function Plan({ ctx }: { ctx: Ctx }) {
  const { me } = useParts();
  const [technical] = useTechnical();
  const { decision, card, app } = ctx;
  const { kind, id } = card.item;
  const idea = kind === "idea";
  const costs = levelOf(me, "costs") !== "off";

  const item = useLoaded<{ limit?: number; tries?: TriesChoice }>(
    `/${kind}s/${id}`,
    [idea ? "idea" : "ticket"],
  );
  const tickets = useLoaded<Ticket[]>("/tickets", ["ticket"]);
  const estimate = useLoaded<CostEstimate>(
    `/costs/estimate?itemKind=${kind}&itemId=${id}`,
    ["decision", "idea", "ticket", "job"],
  );
  const needed = [
    item,
    ...(idea ? [tickets] : []),
    ...(costs ? [estimate] : []),
  ];
  const failed = needed.find((read) => read.error);
  const there = needed.every((read) => read.data !== undefined);

  const limitDraft = useDraft<number | null>(
    me.person.id,
    `decision/${decision.id}/limit`,
    null,
  );
  const triesDraft = useDraft<TriesChoice | "">(
    me.person.id,
    `decision/${decision.id}/tries`,
    "",
  );

  const { at } = useStrategies();
  // What one has signed, all sign.
  const fixed = decision.signatures.length > 0;
  const range = estimate.data?.range;
  const known = !!range && range.high > 0;
  const set = decision.limit ?? item.data?.limit;
  const limit = fixed
    ? set
    : (limitDraft.value ?? set ?? (known ? proposed(range.high) : undefined));
  const usual = at(app?.strategy)?.strategy.tries;
  const chosen =
    (fixed ? "" : triesDraft.value) ||
    decision.tries ||
    item.data?.tries ||
    tries.find((t) => t.value === usual)?.value;
  const mine = costs && known && limit !== undefined;

  const own = idea ? (tickets.data ?? []).filter((t) => t.ideaId === id) : [];
  const noPrice = estimate.data?.noPrice ?? [];
  // The server refuses the first yes to a split with gaps, and names them.
  const read = ctx.documents?.data ?? [];
  const open =
    idea && own.length > 0
      ? coverageOf(
          pointsOf(read),
          read.find((d) => d.type === "screen_map")?.screens ?? [],
          own.filter((t) => t.state !== "cancelled"),
        ).open
      : [];

  return (
    <Card
      ctx={ctx}
      body={{
        loaded: there && documentsThere(ctx),
        ...(mine && { yes: `Start the work for up to ${dollars(limit)}` }),
        send: () => ({
          ...(!fixed && mine && { limit }),
          ...(!fixed && idea && chosen && { tries: chosen }),
        }),
        clear: () => {
          limitDraft.clear();
          triesDraft.clear();
        },
        show: (
          <>
            {!there &&
              (failed ? (
                <div className={styles.line}>
                  <span role="alert">
                    The plan did not come. {failed.error}
                  </span>
                  <Button
                    onClick={() => {
                      for (const read of needed) read.reload();
                    }}
                  >
                    Try again
                  </Button>
                </div>
              ) : (
                <Loading />
              ))}
            {costs && range && isOpen(decision) && (
              <>
                {mine ? (
                  <PriceLimit
                    money={{
                      estimate: rangeOf(range.low, range.high),
                      limit,
                      ...(!fixed &&
                        ctx.answering && {
                          onLimitChange: limitDraft.change,
                        }),
                      format: dollars,
                      unit: "$",
                      step: 5,
                      min: 1,
                    }}
                  />
                ) : (
                  <p className={styles.quiet}>Estimate: price not known</p>
                )}
                {noPrice.length > 0 && (
                  <p className={styles.quiet}>
                    For some of the work the price is not known
                    {technical && ` (${noPrice.join(", ")})`}. It is counted as
                    small work.
                  </p>
                )}
              </>
            )}
            {open.length > 0 && (
              <PreviewRows
                label="Not covered by a ticket"
                rows={open.map((one) => ({
                  id: one.id,
                  label: one.name,
                  state: { tone: "bad", word: "No ticket" },
                }))}
              />
            )}
            {own.length > 0 && (
              <PreviewRows label="The tickets" rows={rowsOf(own)} />
            )}
            <Documents ctx={ctx} label="What was written" />
            <Facts ctx={ctx} />
            {idea && there && (
              <div className={styles.choose}>
                <strong>Which tickets do you want to try yourself?</strong>
                <ViewSwitch
                  label="Which tickets do you want to try yourself?"
                  options={tries}
                  value={chosen ?? ""}
                  disabled={fixed || !ctx.answering}
                  onValueChange={(value) =>
                    triesDraft.change(value as TriesChoice)
                  }
                />
                <span className={styles.quiet}>
                  {tries.find((t) => t.value === chosen)?.line}
                </span>
              </div>
            )}
          </>
        ),
      }}
    />
  );
}
