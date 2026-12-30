// How many agents work against the limits, and what the last hour cost.
import { type AppShort, may, type RunList } from "@asmodeus/contracts";
import { Link, Meter, MeterPart } from "@asmodeus/ui";
import { pageAt, sees } from "../../app/pages.ts";
import { useParts } from "../../parts/context.ts";
import { count } from "../tickets/words.ts";
import styles from "./Running.module.css";
import { hourSpend, providerName } from "./rows.ts";

const limits = "/settings/limits";

export function Capacity({
  list,
  app,
  apps,
}: {
  list: RunList;
  /** The one that is open. */
  app: AppShort | undefined;
  apps: AppShort[];
}) {
  const { me } = useParts();
  const shown = app ? list.apps.filter((a) => a.appId === app.id) : list.apps;
  const value = app ? (shown[0]?.working ?? 0) : list.working;
  const most = shown.reduce((sum, a) => sum + a.most, 0);
  const costs = may(me, "costs", "view");
  const rate = costs ? hourSpend(list.lastHour, "/h") : undefined;
  const spend = costs ? hourSpend(list.lastHour) : undefined;

  const providers = new Map<string, number>();
  for (const run of list.runs) {
    if (run.state !== "working" || (app && run.appId !== app.id)) continue;
    const name = run.provider ? providerName(run.provider) : "Not known yet";
    providers.set(name, (providers.get(name) ?? 0) + 1);
  }
  const page = pageAt(limits)?.page;

  return (
    <Meter
      value={value}
      most={most}
      text={`${value} of ${count(most, "agent")} working`}
      more={rate}
      label="Agents and spend"
    >
      <MeterPart
        heading="Agents that work now"
        rows={[...providers].map(([name, n]) => ({ name, value: String(n) }))}
        note={shown.map((a) => {
          const name = apps.find((one) => one.id === a.appId)?.name;
          return (
            name && (
              <span key={a.appId} className={styles.line}>
                At most {a.most} at once in {name}.
              </span>
            )
          );
        })}
      />
      {spend && (
        <MeterPart
          heading="Spend, last hour"
          rows={[{ name: app ? "All apps" : "Spent", value: spend }]}
        />
      )}
      {page && sees(me, page) && <Link href={limits}>Change the limits</Link>}
    </Meter>
  );
}
