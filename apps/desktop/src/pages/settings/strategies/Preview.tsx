import type { StrategyRow } from "@asmodeus/contracts";
import {
  Beside,
  BesideBlock,
  BesideRow,
  Button,
  Figures,
  Flag,
} from "@asmodeus/ui";
import type { ReactNode } from "react";
import { useParts } from "../../../parts/context.ts";
import { limit } from "../../../parts/decision/money.ts";
import styles from "../Settings.module.css";
import {
  about,
  compareRows,
  depths,
  duration,
  estimate,
  notDone,
  price,
  stageLines,
  yeses,
} from "./words.ts";

/** The numbers that tell strategies apart. */
export function StrategyFigures({
  row,
  careful,
}: {
  row: StrategyRow;
  careful: StrategyRow | undefined;
}) {
  const { alone } = useParts().me;
  const { strategy, base } = row;
  const { usd, minutes } = estimate(strategy, base);
  const less =
    !!careful && usd < estimate(careful.strategy, careful.base).usd - 0.5;
  const n = yeses(strategy, alone);
  const word = n === 1 ? "yes" : "yeses";
  return (
    <Figures
      label={`${strategy.name} in numbers`}
      figures={[
        {
          value: String(n),
          text: alone ? `${word} from you` : `${word} from people`,
        },
        {
          value: price(usd),
          text: "for an idea with 5 tickets",
          tone: less ? "good" : undefined,
        },
        { value: duration(minutes), text: "of agent time for it" },
        {
          value: limit(strategy.ticketBudgetUSD),
          text: "is the limit for a ticket. Then it asks",
        },
      ]}
    />
  );
}

export function Kind({
  row,
  isDefault,
}: {
  row: StrategyRow;
  isDefault: boolean;
}) {
  return (
    <>
      <Flag tone="neutral" word={row.strategy.custom ? "Custom" : "Built-in"} />
      {row.edited && <Flag tone="warn" word="Edited" />}
      {isDefault && <Flag tone="good" word="Default for new apps" />}
    </>
  );
}

export function Preview({
  row,
  careful,
  isDefault,
  onOpen,
  actions,
}: {
  row: StrategyRow;
  careful: StrategyRow | undefined;
  isDefault: boolean;
  onOpen: () => void;
  actions: ReactNode;
}) {
  const { strategy } = row;
  const { alone } = useParts().me;
  return (
    <Beside label={`Preview of ${strategy.name}`}>
      <div className={styles.intro}>
        <h2 className={styles.name}>{strategy.name}</h2>
        <span className={styles.flags}>
          <Kind row={row} isDefault={isDefault} />
        </span>
        <p className={styles.text}>{about(row)}</p>
        <p className={styles.text}>
          <strong>What it does not do:</strong> {notDone(strategy)}
        </p>
      </div>
      <Button onClick={onOpen}>Open {strategy.name}</Button>
      {actions}
      <StrategyFigures row={row} careful={careful} />
      <BesideBlock heading="Stages">
        {stageLines(strategy).map((line) => (
          <BesideRow
            key={line.key}
            title={line.name}
            note={
              line.gate?.waits && (alone ? "You decide" : "A person decides")
            }
            end={depths[line.depth]}
          />
        ))}
      </BesideBlock>
      <BesideBlock heading="What is checked">
        {compareRows(alone)
          .slice(0, -3)
          .map(({ name, text }) => (
            <BesideRow key={name} title={name} note={text(row)} />
          ))}
      </BesideBlock>
      {row.apps && (
        <BesideBlock
          heading="Apps that follow it"
          empty={
            row.apps.length
              ? undefined
              : "No app follows it yet. Move one here from its Apps tab."
          }
        >
          {row.apps.map((app) => (
            <BesideRow key={app.id} title={app.name} />
          ))}
        </BesideBlock>
      )}
    </Beside>
  );
}
