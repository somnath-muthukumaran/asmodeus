// How careful the work on an app is: all strategies side by side, and one of
// them opened. Which one, and which of its tabs, stands in the address.
import { may, type StrategyRow } from "@asmodeus/contracts";
import {
  Button,
  CompareTable,
  Icon,
  LinkButton,
  Menu,
  PageHead,
  PageState,
  RowList,
} from "@asmodeus/ui";
import { useState } from "react";
import { whoCan } from "../../../app/words.ts";
import { hasDraft } from "../../../lib/drafts.ts";
import { useSession } from "../../../lib/session.ts";
import { useParts } from "../../../parts/context.ts";
import { ListState } from "../../../parts/ListState.tsx";
import { useStrategies } from "../../../parts/strategies.ts";
import { Copy } from "./Copy.tsx";
import { Detail, placeOf } from "./Detail.tsx";
import { Preview } from "./Preview.tsx";
import styles from "./Strategies.module.css";
import { pathOf, useSend } from "./useSend.ts";
import { compareRows, duration, estimate, price, yeses } from "./words.ts";

const page = "/settings/strategies";

export function Strategies() {
  const { me, address, go, ask, done, back } = useParts();
  const { connection } = useSession();
  const { data, error, reload, rows, at } = useStrategies();
  const send = useSend();
  const [copying, setCopying] = useState<StrategyRow>();
  const params = new URLSearchParams(address.split("?", 2)[1] ?? "");
  const edits = may(me, "settings", "edit");
  // Without the server a change of the settings has to wait.
  const wait = connection.wait;

  const to = (next: Record<string, string>, replace = false) => {
    const query = new URLSearchParams(next).toString();
    go(query ? `${page}?${query}` : page, replace);
  };
  const defaultKey = data?.defaultKey ?? "production";
  const careful = at("production");

  /** The buttons that a strategy has here and on its own page. */
  const actionsOf = (row: StrategyRow) => {
    const { name } = row.strategy;
    if (!edits) return null;
    const setDefault = (key: string) =>
      send("PUT", "/default-strategy", { strategy: key });
    return (
      <>
        {row.key !== defaultKey && (
          <Button
            disabled={!!wait}
            onClick={() =>
              ask({
                title: `Make ${name} the default for new apps?`,
                text: `New apps start in ${name}. Apps that already follow a strategy keep it.`,
                confirmLabel: "Make default",
                run: async () => {
                  await setDefault(row.key);
                  done(`New apps now start in ${name}.`, async () => {
                    await setDefault(defaultKey);
                    reload();
                  });
                },
              })
            }
          >
            Make default
          </Button>
        )}
        <Button disabled={!!wait} onClick={() => setCopying(row)}>
          Duplicate
        </Button>
        {row.strategy.custom && (
          <Button
            disabled={!!wait}
            onClick={() =>
              ask({
                title: `Delete ${name}?`,
                text: me.alone
                  ? "It cannot be brought back."
                  : "It is removed for everyone, and cannot be brought back.",
                confirmLabel: "Delete strategy",
                danger: true,
                run: async () => {
                  await send("DELETE", pathOf(row.key));
                  to({}, true);
                  done(`Deleted ${name}.`);
                },
              })
            }
          >
            Delete
          </Button>
        )}
      </>
    );
  };

  const copy = copying && (
    <Copy
      row={copying}
      onClose={() => setCopying(undefined)}
      onMade={(key, name) => {
        setCopying(undefined);
        to({ open: key });
        done(`Made ${name}. Nothing uses it until an app is moved to it.`);
      }}
    />
  );

  const opened = params.get("open");
  if (opened && data) {
    const row = at(opened);
    if (!row) {
      return (
        <>
          <PageHead title="Strategies" {...(back && { back })} />
          <PageState
            kind="error"
            title="This strategy does not exist any more."
            action={
              <Button onClick={() => to({}, true)}>All strategies</Button>
            }
          />
        </>
      );
    }
    return (
      <>
        <Detail
          key={row.key}
          row={row}
          rows={rows}
          careful={careful}
          isDefault={row.key === defaultKey}
          edits={edits}
          actions={actionsOf(row)}
          tab={params.get("tab") ?? "stages"}
          onTab={(tab) => to({ open: row.key, tab }, true)}
          onBack={() => to({ show: row.key })}
        />
        {copy}
      </>
    );
  }

  const shown = at(params.get("show") ?? "") ?? at(defaultKey) ?? rows[0];
  const head = (
    <PageHead
      title="Strategies"
      text="How carefully agents work on an app, what it costs, and when they ask you. Every app follows one strategy."
      {...(back && { back })}
      actions={
        edits &&
        data && (
          <Menu
            align="end"
            trigger={
              <Button variant="main" disabled={!!wait} title={wait}>
                <Icon name="plus" />
                New strategy
              </Button>
            }
            items={rows.map((row) => ({
              group: "Start from",
              label: row.strategy.name,
              note: row.strategy.for,
              onSelect: () => setCopying(row),
            }))}
          />
        )
      }
    />
  );
  return (
    <div className={styles.page}>
      {head}
      <ListState
        loading={!data && !error}
        error={error}
        onRetry={reload}
        total={data ? rows.length : undefined}
        empty={{ title: "No strategies" }}
        viewOnly={edits ? undefined : "settings"}
        offline={connection.state !== "online"}
      >
        <div className={styles.split}>
          <div className={styles.main}>
            <RowList
              label="Strategies"
              titleHeader="Strategy"
              columns={[
                {
                  header: me.alone ? "Your yeses" : "Yeses",
                  width: "5.5rem",
                  align: "end",
                },
                { header: "Agent time", width: "6.5rem", align: "end" },
                { header: "Price", width: "5.5rem", align: "end" },
              ]}
              current={shown?.key}
              onOpen={(key) => to({ show: key }, true)}
              groups={[
                {
                  id: "all",
                  rows: rows.map((row) => {
                    const { strategy, base, key } = row;
                    const { usd, minutes } = estimate(strategy, base);
                    return {
                      id: key,
                      title: strategy.name,
                      note: row.apps?.length
                        ? row.apps.map((a) => a.name).join(", ")
                        : "No app follows it",
                      flags: [
                        ...(key === defaultKey
                          ? [{ tone: "good" as const, word: "Default" }]
                          : []),
                        ...(strategy.custom
                          ? [{ tone: "neutral" as const, word: "Custom" }]
                          : []),
                        ...(row.edited
                          ? [{ tone: "warn" as const, word: "Edited" }]
                          : []),
                        ...(hasDraft(me.person.id, placeOf(key))
                          ? [{ tone: "info" as const, word: "Not saved" }]
                          : []),
                      ],
                      cells: [
                        String(yeses(strategy, me.alone)),
                        duration(minutes),
                        price(usd),
                      ],
                    };
                  }),
                },
              ]}
            />
            <section className={styles.part}>
              <h2 className={styles.heading}>Side by side</h2>
              <CompareTable
                label="Strategies side by side"
                options={rows.map(({ key, strategy }) => ({
                  id: key,
                  name: (
                    <LinkButton
                      title={strategy.for}
                      onClick={() => to({ show: key }, true)}
                    >
                      {strategy.name}
                    </LinkButton>
                  ),
                }))}
                {...(shown && { chosen: shown.key })}
                chosenWord="Shown"
                groups={[
                  {
                    rows: compareRows(me.alone).map(({ name, text }) => ({
                      id: name,
                      name,
                      cells: rows.map(text),
                    })),
                  },
                ]}
              />
              <p className={styles.small}>
                The last three lines are for an example: one idea with five
                tickets. Prices and times are estimates; the real ones can be
                half or double.
              </p>
            </section>
            <p className={styles.small}>
              {me.alone
                ? "An app keeps its strategy until you move it, from the strategy’s Apps tab."
                : `${whoCan(me.access, "settings", "edit")} can move an app to another strategy, from the strategy’s Apps tab.`}{" "}
              Work already running keeps the strategy it started with, and edits
              apply to work that starts after you save.
            </p>
          </div>
          {shown && (
            <Preview
              row={shown}
              careful={careful}
              isDefault={shown.key === defaultKey}
              onOpen={() => to({ open: shown.key })}
              actions={
                edits && (
                  <span className={styles.buttons}>{actionsOf(shown)}</span>
                )
              }
            />
          )}
        </div>
      </ListState>
      {copy}
    </div>
  );
}
