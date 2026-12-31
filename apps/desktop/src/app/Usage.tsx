// What the tools of the person used, how much of each plan is left, and what
// the month has cost. Amounts are missing for those who may not see costs.
import {
  type CostSum,
  providerDefaults,
  strategyDefaults,
  type UsagePanel,
} from "@asmodeus/contracts";
import {
  Button,
  Flyout,
  IconButton,
  Link,
  Loading,
  PaceBar,
  type PaceBarProps,
} from "@asmodeus/ui";
import { useLoaded, useSession } from "../lib/session.ts";
import { useApps } from "../parts/apps.ts";
import { useParts } from "../parts/context.ts";
import { Time } from "../parts/time.tsx";
import { pageAt, sees } from "./pages.ts";
import styles from "./Usage.module.css";

type Tool = UsagePanel["tools"][number];
type PlanWindow = Tool["windows"][number];
/** The server leaves the amounts out for those who may not see costs. */
type Sum = Partial<CostSum>;

const dollars = (usd: number) =>
  usd > 0 && usd < 0.01
    ? "under $0.01"
    : `$${usd.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** The amount in words. Nothing when the person may not see it. */
function amount({ usd, notKnown = 0 }: Sum): string | undefined {
  if (usd === undefined) return undefined;
  if (!notKnown) return dollars(usd);
  return usd > 0
    ? `${dollars(usd)}, price not known for part`
    : "price not known";
}

const tokens = (sum: Sum) =>
  (sum.input ?? 0) +
  (sum.cacheWrite ?? 0) +
  (sum.cacheRead ?? 0) +
  (sum.output ?? 0);

function today(sum: Sum): string | undefined {
  if (sum.lines === 0) return "Nothing used today";
  const words = amount(sum);
  return words && `${words.replace(/^p/, "P")} today`;
}

/** As `today`, with the tokens where the amount is not complete. */
const todayInFull = (sum: Sum) => {
  const words = today(sum);
  if (!words || !sum.notKnown) return words;
  return `${words} · ${tokens(sum).toLocaleString("en-US")} tokens`;
};

const toolName = (key: string) =>
  providerDefaults.providers.find((p) => p.key === key)?.name ?? key;

const stageName = (key: string) =>
  strategyDefaults.stages.find((s) => s.key === key)?.name ?? key;

const clock = new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit",
  minute: "2-digit",
});
const weekday = new Intl.DateTimeFormat("en-GB", { weekday: "short" });
const date = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
});

function resets(at: Date, now: number): string {
  const minutes = Math.max(1, Math.round((at.getTime() - now) / 60_000));
  if (minutes < 60) return `resets in ${minutes} min`;
  if (minutes < 24 * 60) {
    const rest = minutes % 60;
    return `resets in ${Math.floor(minutes / 60)} h${rest ? ` ${rest} min` : ""}`;
  }
  const day = minutes < 7 * 24 * 60 ? weekday : date;
  return `resets ${day.format(at)} ${clock.format(at)}`;
}

/** How one period of a plan stands. */
export function bar(
  window: PlanWindow,
  warnAt: number,
  now = Date.now(),
): PaceBarProps {
  const { name, used, minutes, resetsAt } = window;
  const at = resetsAt ? new Date(resetsAt) : undefined;
  const pace =
    at && minutes
      ? Math.min(1, Math.max(0, 1 - (at.getTime() - now) / (minutes * 60_000)))
      : undefined;
  const [text, tone]: [string?, PaceBarProps["tone"]?] =
    used >= 1
      ? ["Used up", "bad"]
      : used >= 0.95
        ? ["Almost out", "warn"]
        : used >= warnAt
          ? ["Runs low", "warn"]
          : pace === undefined
            ? []
            : used > pace + 0.1
              ? ["Ahead of even pace", "warn"]
              : [used < pace - 0.1 ? "Under pace" : "On pace"];
  return {
    label: name,
    used,
    valueText: `${Math.round(used * 100)}%`,
    ...(at && { note: resets(at, now) }),
    ...(pace !== undefined && { pace, paceLabel: "Even pace for this window" }),
    ...(text && { text }),
    ...(tone && { tone }),
  };
}

/** A tool whose plan is nearly or all used, and what goes on instead. */
function shortOf({ tools, warnAt }: UsagePanel): string | undefined {
  const over = tools.find((tool) => tool.usedUp);
  const low = tools.find((tool) => tool.windows.some((w) => w.used >= warnAt));
  const tool = over ?? low;
  if (!tool) return undefined;
  const name = toolName(tool.provider);
  const next = tool.next ? `, ${toolName(tool.next)} takes over` : "";
  if (over) return `${name}: the limit is reached${next}`;
  return next && `${name} runs low${next}`;
}

/** One line for the sidebar, when there is no bar to show. */
const inShort = (tools: Tool[]) =>
  tools.length > 0 && tools.every((tool) => tool.ready === false)
    ? "No tool is signed in on this computer"
    : "No plan use reported yet";

/** When each answer was first shown, which is when it came. */
const came = new WeakMap<UsagePanel, string>();
function timeOf(data: UsagePanel) {
  const at = came.get(data) ?? new Date().toISOString();
  came.set(data, at);
  return at;
}

export function Usage({ collapsed }: { collapsed: boolean }) {
  const { app } = useApps();
  const { connection } = useSession();
  const { data, error, old, reload } = useLoaded<UsagePanel>(
    app ? `/usage?appId=${encodeURIComponent(app.id)}` : "/usage",
    ["job", "stage_run", "app", "person", "cost_line"],
  );
  if (collapsed) return null;

  const short = data && shortOf(data);
  const usedUp = data?.tools.some((tool) => tool.usedUp);
  const most = (data?.tools ?? [])
    .flatMap((tool) =>
      tool.windows.map((w) => ({
        ...bar(w, data?.warnAt ?? 1),
        label: `${toolName(tool.provider)} ${w.name}`,
      })),
    )
    .sort((a, b) => b.used - a.used)
    .slice(0, 2);

  return (
    <Flyout
      title="Usage"
      note={
        data && (
          <>
            Updated <Time at={timeOf(data)} />
          </>
        )
      }
      actions={
        <IconButton
          icon="stale"
          label="Refresh usage"
          title="Refresh usage"
          onClick={reload}
        />
      }
      trigger={
        <button type="button" className={styles.button}>
          <span className={styles.line}>
            <span>Usage</span>
            <span className={styles.today}>{data && today(data.today)}</span>
          </span>
          {short && <span className={styles.words}>{short}</span>}
          {data &&
            !usedUp &&
            (most.length > 0 ? (
              most.map((one) => <PaceBar key={one.label} {...one} small />)
            ) : (
              <span className={styles.words}>{inShort(data.tools)}</span>
            ))}
        </button>
      }
    >
      {(old || connection.state !== "online") && data && (
        <p className={styles.words}>
          Not up to date: this is what was loaded last.
        </p>
      )}
      {data ? (
        <Panel data={data} app={app?.name} />
      ) : error ? (
        <p className={styles.words} role="alert">
          {error}
        </p>
      ) : (
        <Loading />
      )}
    </Flyout>
  );
}

function Panel({ data, app }: { data: UsagePanel; app: string | undefined }) {
  const { me } = useParts();
  const costs = pageAt("/settings/costs");
  const stages = [...new Set(data.agents.map(stageName))];
  return (
    <>
      {data.tools.map((tool) => (
        <ToolUse key={tool.provider} tool={tool} warnAt={data.warnAt} />
      ))}
      <p className={styles.words}>
        {stages.length > 0
          ? `Working on your computer now: ${stages.join(", ")}`
          : "No agent works on your computer now."}
      </p>
      <Month month={data.month} name={app ?? "all apps"} />
      {costs && sees(me, costs.page) && (
        <Link href="/settings/costs">See all costs</Link>
      )}
      <p className={styles.words}>
        Limits come from each tool, on your own sign-in. The line on each bar is
        even pace.
      </p>
    </>
  );
}

function ToolUse({ tool, warnAt }: { tool: Tool; warnAt: number }) {
  const name = toolName(tool.provider);
  return (
    <section className={styles.tool} aria-label={name}>
      <span className={styles.line}>
        <strong>{name}</strong>
        <span className={styles.today}>{todayInFull(tool.today)}</span>
      </span>
      {tool.usedUp && (
        <span>
          The limit is reached.
          {tool.next && ` Work goes to ${toolName(tool.next)}.`}
        </span>
      )}
      {tool.windows.map((w) => (
        <PaceBar key={w.name} {...bar(w, warnAt)} />
      ))}
      {tool.ready === undefined && (
        <span className={styles.words}>Not looked at yet.</span>
      )}
      {tool.ready === false && (
        <span className={styles.words}>
          Not signed in on this computer.{" "}
          <Link href="/settings/your-providers">Your providers</Link>
        </span>
      )}
      {tool.ready && tool.windows.length === 0 && (
        <span className={styles.words}>
          {name} has not said how much of its plan is used.
        </span>
      )}
    </section>
  );
}

function Month({
  month: { sum, limit, over },
  name,
}: {
  month: UsagePanel["month"];
  name: string;
}) {
  const label = `This month in ${name}`;
  const spent: Sum = sum;
  const words = amount(spent);
  if (words === undefined) {
    return (
      <div className={styles.tool}>
        <span>{label}</span>
        <span>{over ? "The limit is reached." : "Within the limit"}</span>
      </div>
    );
  }
  const all = spent.notKnown
    ? `${words} · ${tokens(spent).toLocaleString("en-US")} tokens`
    : words;
  const of = limit === undefined ? "" : ` of $${limit.toLocaleString("en-US")}`;
  return (
    <div className={styles.tool}>
      {limit ? (
        <PaceBar
          label={label}
          used={(spent.countsAs ?? 0) / limit}
          valueText={`${all}${of}`}
          {...(over && { tone: "bad" })}
        />
      ) : (
        <span className={styles.line}>
          <span>{label}</span>
          <span className={styles.today}>{`${all}${of}`}</span>
        </span>
      )}
      {over && <span>The limit is reached.</span>}
    </div>
  );
}

export function AgentsHere({ count }: { count: number }) {
  const { me, go } = useParts();
  const running = pageAt("/running");
  if (count < 1 || !running || !sees(me, running.page)) return null;
  return (
    <Button
      variant="quiet"
      className={styles.agents}
      onClick={() => go("/running")}
    >
      {count === 1 ? "1 agent" : `${count} agents`}
    </Button>
  );
}
