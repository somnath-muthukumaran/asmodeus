import type { ProviderList, ProviderRules } from "@asmodeus/contracts";
import {
  Button,
  Choice,
  NumberField,
  PickMenu,
  SettingsGroup,
  SettingsRow,
} from "@asmodeus/ui";
import { useParts } from "../../../parts/context.ts";
import { providerName } from "../../running/rows.ts";
import styles from "../Settings.module.css";
import type { Change, Run } from "./useProviders.ts";
import { moved, notYet, profilesOf } from "./words.ts";

const levels = Array.from({ length: 10 }, (_, at) => 50 + at * 5);
const usualCaps = { personUSD: 50, organisationUSD: 400 };

/** These hold for all coding tools together. */
export function Limits({
  list: { rules, providers },
  fixed,
  run,
  change,
}: {
  list: ProviderList;
  fixed: boolean;
  run: Run;
  change: Change;
}) {
  const { me } = useParts();
  const set = (patch: Partial<ProviderRules>, said: string) =>
    run(() => change({ ...rules, ...patch }, said));
  const keys = providers.map((row) => row.key);
  const warn = `${Math.round(rules.warnAt * 100)}%`;
  const caps = rules.caps ?? usualCaps;
  const cap = (patch: Partial<typeof caps>, name: string, value: number) =>
    set(
      { caps: { ...caps, ...patch } },
      `${name} stops at $${value} in a month.`,
    );
  const order = (key: string, by: 1 | -1) => {
    const next = moved(keys, key, by);
    set(
      { order: next },
      `The order is ${next.map(providerName).join(", then ")}.`,
    );
  };
  return (
    <div className={styles.part}>
      <p className={styles.text}>These settings hold for all providers.</p>
      <Choice
        label="When a person’s plan runs out"
        options={[
          {
            value: "next",
            label: "Hand off to the next provider",
            lines: ["The task carries on with its briefing. Recommended."],
          },
          {
            value: "ask",
            label: "Pause and ask",
            lines: ["The task waits, and its owner gets an Inbox card."],
          },
        ]}
        value={rules.whenUsedUp}
        disabled={fixed}
        onValueChange={(value) =>
          set(
            { whenUsedUp: value as ProviderRules["whenUsedUp"] },
            value === "next"
              ? "Tasks hand off to the next provider."
              : "Tasks pause and ask.",
          )
        }
      />
      <SettingsGroup>
        <SettingsRow label="Warn when a usage window reaches">
          {fixed ? (
            warn
          ) : (
            <PickMenu
              title="Warn at"
              filterAbove={levels.length}
              options={levels.map((n) => ({
                value: String(n),
                label: `${n}%`,
              }))}
              value={String(Math.round(rules.warnAt * 100))}
              onPick={(value) =>
                set(
                  { warnAt: Number(value) / 100 },
                  `The warning comes at ${value}%.`,
                )
              }
              trigger={<Button aria-label={`Warn at ${warn}`}>{warn}</Button>}
            />
          )}
        </SettingsRow>
      </SettingsGroup>
      <SettingsGroup
        heading={
          me.alone ? "Fallback order" : "Fallback order, for the organisation"
        }
      >
        {providers.map((row, at) => {
          const name = providerName(row.key);
          return (
            <SettingsRow
              key={row.key}
              label={`${at + 1}. ${name}`}
              {...(row.off && { text: "Off, skipped" })}
            >
              <Button
                variant="quiet"
                aria-label={`Move ${name} up`}
                disabled={fixed || at === 0}
                onClick={() => order(row.key, -1)}
              >
                ↑
              </Button>
              <Button
                variant="quiet"
                aria-label={`Move ${name} down`}
                disabled={fixed || at === providers.length - 1}
                onClick={() => order(row.key, 1)}
              >
                ↓
              </Button>
            </SettingsRow>
          );
        })}
      </SettingsGroup>
      <p className={styles.small}>
        A task that runs out hands off to the next provider with its briefing.
        It never goes to a smaller model without a yes.
      </p>
      <section className={styles.part}>
        <h2 className={styles.heading}>Spend caps</h2>
        <p className={styles.text}>
          For profiles only. Plans such as Max and Pro have their own limits.
        </p>
        {profilesOf(rules).length === 0 ? (
          <p className={styles.small}>There is no profile yet.</p>
        ) : (
          <>
            <div className={styles.numbers}>
              {!me.alone && (
                <NumberField
                  label="Each person, a month, in dollars"
                  value={caps.personUSD}
                  min={1}
                  max={100_000}
                  step={10}
                  disabled={fixed}
                  onValueChange={(personUSD) =>
                    cap({ personUSD }, "Each person", personUSD)
                  }
                />
              )}
              <NumberField
                label={
                  me.alone
                    ? "A month, in dollars"
                    : "The organisation, a month, in dollars"
                }
                value={caps.organisationUSD}
                min={1}
                max={1_000_000}
                step={50}
                disabled={fixed}
                onValueChange={(organisationUSD) =>
                  cap(
                    { organisationUSD },
                    me.alone ? "Work in profiles" : "The organisation",
                    organisationUSD,
                  )
                }
              />
            </div>
            <p className={styles.small}>{notYet}</p>
          </>
        )}
      </section>
    </div>
  );
}
