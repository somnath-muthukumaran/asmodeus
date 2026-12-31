// What the AI work costs. The view stands in the address, so Back goes to the
// one before.
import { type CostOverview, may } from "@asmodeus/contracts";
import {
  Button,
  Chip,
  FigureChoice,
  LinkButton,
  PageHead,
  Share,
  Table,
  ViewSwitch,
} from "@asmodeus/ui";
import { useRef, useState } from "react";
import { useLoaded, useSession } from "../../../lib/session.ts";
import { useApps } from "../../../parts/apps.ts";
import { useParts } from "../../../parts/context.ts";
import { dollars } from "../../../parts/decision/money.ts";
import { ListState } from "../../../parts/ListState.tsx";
import { saveText } from "../../../shell/index.ts";
import styles from "../Settings.module.css";
import own from "./Costs.module.css";
import { Hidden } from "./Hidden.tsx";
import { Limit, type LimitOf } from "./Limit.tsx";
import {
  cards,
  hasLimits,
  headers,
  nameOf,
  noteOf,
  rowAmount,
  shareOf,
  tableFile,
  total,
  type View,
  viewOf,
  waysFor,
} from "./words.ts";

const page = "/settings/costs";

export function Costs() {
  const { me, back } = useParts();
  const sees = may(me, "costs", "view");
  return sees ? (
    <Amounts />
  ) : (
    <div className={styles.page}>
      <PageHead
        title="Costs"
        text="What the AI work costs."
        {...(back && { back })}
      />
      <div className={styles.scroll}>
        <div className={styles.detail}>
          <Hidden />
        </div>
      </div>
    </div>
  );
}

function Amounts() {
  const { me, address, go, back, done } = useParts();
  const { connection } = useSession();
  const { appOf } = useApps();
  const wanted = viewOf(address, me.alone);
  const query = new URLSearchParams({
    period: wanted.period,
    by: wanted.by,
    ...(wanted.appId && { appId: wanted.appId }),
  });
  const { data, error, reload } = useLoaded<CostOverview>(
    `/costs/overview?${query}`,
    ["cost_line", "app", "organisation", "ticket", "person"],
  );
  // The numbers before stay in sight until the new ones are there.
  const last = useRef<{ data: CostOverview; view: View }>(undefined);
  if (data) last.current = { data, view: wanted };
  const shown = error ? undefined : last.current;
  const [limit, setLimit] = useState<LimitOf>();

  const to = (next: View) => {
    const { period, by, appId } = next;
    const params = new URLSearchParams({
      period,
      by,
      ...(appId && { app: appId }),
    });
    go(`${page}?${params}`);
  };
  const appName = appOf(wanted.appId)?.name;
  const nameOfAll = (view: View) =>
    view.appId ? (appName ?? "This app") : "Everything";
  const save = async () => {
    if (!shown) return;
    const file = tableFile(shown.data, shown.view, nameOfAll(shown.view));
    try {
      if (await saveText(file.name, file.text)) done(`Saved ${file.name}.`);
    } catch {
      done("The file could not be saved.");
    }
  };

  return (
    <div className={styles.page}>
      <PageHead
        title="Costs"
        text="The value of the AI work, at the list price of each provider. Each person pays a plan, so this is not an invoice."
        {...(back && { back })}
        actions={
          <Button disabled={!shown?.data.rows.length} onClick={save}>
            Download table
          </Button>
        }
      />
      <div className={styles.scroll}>
        <div className={styles.detail}>
          <ListState
            loading={!shown && !error}
            error={error}
            onRetry={reload}
            total={shown && 1}
            empty={{ title: "No costs yet" }}
            offline={connection.state !== "online"}
          >
            {shown && (
              <>
                <FigureChoice
                  label="Period"
                  options={cards(shown.data)}
                  value={wanted.period}
                  onValueChange={(period) =>
                    to({ ...wanted, period: period as View["period"] })
                  }
                />
                <div className={own.bar}>
                  <ViewSwitch
                    label="Show by"
                    options={waysFor(me.alone)}
                    value={wanted.by}
                    onValueChange={(by) =>
                      to({ ...wanted, by: by as View["by"] })
                    }
                  />
                  {wanted.appId && (
                    <Chip
                      removeLabel="Show all apps"
                      onRemove={() =>
                        to({ period: wanted.period, by: wanted.by })
                      }
                    >
                      Only {nameOfAll(wanted)}
                    </Chip>
                  )}
                </div>
                <Detail
                  {...shown}
                  whole={nameOfAll(shown.view)}
                  onApp={(appId) => to({ ...wanted, by: "ticket", appId })}
                  onLimit={setLimit}
                />
              </>
            )}
          </ListState>
        </div>
      </div>
      {limit && (
        <Limit of={limit} reload={reload} onClose={() => setLimit(undefined)} />
      )}
    </div>
  );
}

function Detail({
  data,
  view,
  whole,
  onApp,
  onLimit,
}: {
  data: CostOverview;
  view: View;
  whole: string;
  onApp: (id: string) => void;
  onLimit: (of: LimitOf) => void;
}) {
  const { me, go } = useParts();
  const edits = may(me, "settings", "edit");
  const { apps } = useApps();
  const limits = hasLimits(view);
  const { by } = view;
  const limitCell = (of: LimitOf) => {
    const words = of.usd === undefined ? "None" : dollars(of.usd);
    // An archived app is only read.
    const inUse = !of.appId || apps.some((app) => app.id === of.appId);
    return edits && inUse ? (
      <LinkButton
        aria-label={`Limit of ${of.name}: ${words}. Change`}
        onClick={() => onLimit(of)}
      >
        {of.usd === undefined ? "Set" : words}
      </LinkButton>
    ) : (
      words
    );
  };
  const open = (row: CostOverview["rows"][number]) => {
    if (!row.key || row.name === undefined) return undefined;
    if (by === "app") return () => onApp(row.key);
    if (by === "ticket" && row.number) {
      return () => go(`/tickets/${row.number}`);
    }
    return undefined;
  };
  return (
    <section className={styles.part} aria-label="Costs in detail">
      {data.rows.length ? (
        <Table
          caption={`Costs by ${headers[by].toLowerCase()}`}
          hideCaption
          columns={[
            { header: headers[by] },
            { header: "Share" },
            { header: "Amount", align: "end" },
            ...(limits
              ? [{ header: "Limit a month", align: "end" as const }]
              : []),
          ]}
          rows={data.rows.map((row) => {
            const name = nameOf(row, by);
            const onOpen = open(row);
            const note = noteOf(row, by);
            return {
              id: row.key,
              cells: [
                <span key="name" className={own.name}>
                  <span>
                    {row.number && (
                      <span className={own.number}>{row.number} </span>
                    )}
                    {onOpen ? (
                      <LinkButton className={own.open} onClick={onOpen}>
                        {name}
                      </LinkButton>
                    ) : (
                      name
                    )}
                  </span>
                  {note && <span className={styles.small}>{note}</span>}
                </span>,
                <Share key="share" value={shareOf(row, data)} />,
                rowAmount(row),
                ...(limits
                  ? [
                      row.key && row.name !== undefined
                        ? limitCell({
                            appId: row.key,
                            name,
                            ...(row.limit !== undefined && { usd: row.limit }),
                          })
                        : "",
                    ]
                  : []),
              ],
            };
          })}
          foot={[
            whole,
            "",
            total(data),
            ...(limits
              ? [
                  limitCell({
                    name: "the organisation",
                    ...(data.limit !== undefined && { usd: data.limit }),
                  }),
                ]
              : []),
          ]}
        />
      ) : (
        <p className={styles.text}>No agent has worked in this time.</p>
      )}
      <p className={styles.small}>
        Work that was stopped counts too.
        {by === "person" &&
          " Work is counted for the person whose computer and plan did it."}
        {data.month.notKnown > 0 &&
          " Where a price is not known, the limit counts a careful estimate."}
      </p>
    </section>
  );
}
