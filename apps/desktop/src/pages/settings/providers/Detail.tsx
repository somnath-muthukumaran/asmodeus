// One coding tool: the connection on this computer, its models, the people, and
// what happens when a plan is used up.
import type { ProviderList, ProviderRow } from "@asmodeus/contracts";
import {
  PageHead,
  PageState,
  Path,
  SettingsGroup,
  Switch,
  Tabs,
} from "@asmodeus/ui";
import { whoCan } from "../../../app/words.ts";
import { useSession } from "../../../lib/session.ts";
import { useParts } from "../../../parts/context.ts";
import { useTechnical } from "../../../parts/technical.tsx";
import { ToolRow } from "../../../parts/tools/ToolRow.tsx";
import { useToolChecks } from "../../../parts/tools/useToolChecks.ts";
import { providerName } from "../../running/rows.ts";
import styles from "../Settings.module.css";
import { Limits } from "./Limits.tsx";
import { Models } from "./Models.tsx";
import { People } from "./People.tsx";
import type { Change, Run } from "./useProviders.ts";
import {
  agentsOf,
  commandOf,
  makerOf,
  movesOf,
  people,
  placeIn,
  withProvider,
} from "./words.ts";

export type Shared = {
  list: ProviderList;
  edits: boolean;
  busy: boolean;
  refused: string | undefined;
  run: Run;
  change: Change;
  onBack: () => void;
};

export function Detail({
  row,
  reload,
  tab,
  onTab,
  ...shared
}: Shared & {
  row: ProviderRow;
  reload: () => void;
  tab: string;
  onTab: (tab: string) => void;
}) {
  const { list, edits, busy, refused, run, change, onBack } = shared;
  const { me, ask, done } = useParts();
  const { connection } = useSession();
  const [technical, setTechnical] = useTechnical();
  const name = providerName(row.key);
  const fixed = !edits || busy || !!connection.wait;
  const agents = agentsOf(row.moves).length;
  const on = list.providers.filter((one) => !one.off);

  const allow = (yes: boolean) => {
    const rules = withProvider(list.rules, row.key, yes);
    if (yes) {
      run(() =>
        change(
          rules,
          `${name} is allowed again. Agents go back to their usual models.`,
        ),
      );
      return;
    }
    if (on.length === 1) {
      done(`${name} is the only provider left on. Allow another one first.`);
      return;
    }
    const moves = movesOf(row.moves, technical);
    ask({
      title: `Turn off ${name}${me.alone ? "" : " for everyone"}?`,
      text: `Running tasks finish. New tasks go to the next provider. ${
        moves.length
          ? `On your computer these agents move: ${moves.join("; ")}.`
          : "No agent on your computer uses it now."
      }`,
      confirmLabel: `Turn off ${name}`,
      run: () =>
        change(
          rules,
          `${name} is off. Running tasks finish; new ones go to the next provider.`,
        ),
    });
  };

  const reach = [
    row.off
      ? "Off for the organisation"
      : `${agents === 1 ? "1 agent uses" : `${agents} agents use`} it on your computer`,
    ...(me.alone
      ? []
      : [`${people(row.connected, list.people.length)} people connected`]),
    ...(row.off ? [] : [`number ${placeIn(list, row.key)} in the order`]),
  ].join(" · ");

  const body = (
    <div className={styles.detail}>
      <p className={styles.small}>{reach}</p>
      {refused && (
        <p className={styles.refused} role="alert">
          {refused}
        </p>
      )}
      <Tabs
        label="Provider settings"
        value={tab}
        onValueChange={onTab}
        end={
          <Switch
            label="Technical details"
            checked={technical}
            onCheckedChange={setTechnical}
          />
        }
        tabs={[
          {
            value: "connection",
            label: "Connection",
            content: <Connection tool={row.key} />,
          },
          {
            value: "models",
            label: "Models",
            content: (
              <Models
                row={row}
                rules={list.rules}
                fixed={fixed}
                run={run}
                change={change}
              />
            ),
          },
          ...(me.alone
            ? []
            : [
                {
                  value: "people",
                  label: "People",
                  content: (
                    <People
                      row={row}
                      list={list}
                      fixed={fixed}
                      run={run}
                      reload={reload}
                    />
                  ),
                },
              ]),
          {
            value: "limits",
            label: "Limits",
            content: (
              <Limits list={list} fixed={fixed} run={run} change={change} />
            ),
          },
        ]}
      />
    </div>
  );

  return (
    <div className={styles.page}>
      <div className={styles.path}>
        <Path
          steps={[{ label: "Providers", onClick: onBack }, { label: name }]}
        />
      </div>
      <PageHead
        title={name}
        text={
          technical
            ? `${makerOf(row.key)} · ${commandOf(row.key)}`
            : makerOf(row.key)
        }
        actions={
          <Switch
            label="Allowed"
            checked={!row.off}
            disabled={fixed}
            onCheckedChange={allow}
          />
        }
      />
      <div className={styles.scroll}>
        {edits || me.alone ? (
          body
        ) : (
          <PageState
            kind="view_only"
            text={`${whoCan(me.access, "settings", "edit")} can change this.`}
          >
            {body}
          </PageState>
        )}
      </div>
    </div>
  );
}

function Connection({ tool }: { tool: string }) {
  const { checks, check, error, refused } = useToolChecks([tool]);
  return (
    <div className={styles.part}>
      {error ? (
        <PageState kind="error" text={error} />
      ) : (
        <SettingsGroup heading="On this computer">
          {checks.map((one) => (
            <ToolRow
              key={one.tool}
              again
              check={one}
              onCheck={() => check([one.tool])}
            />
          ))}
        </SettingsGroup>
      )}
      {refused && (
        <p className={styles.refused} role="alert">
          {refused}
        </p>
      )}
      <section className={styles.part}>
        <h2 className={styles.heading}>How sign-in works</h2>
        <p className={styles.text}>
          {providerName(tool)} has its own sign-in, in the Terminal app of your
          computer. A check tries it with a tiny task.
        </p>
        <p className={styles.text}>
          Asmodeus never sees the password or the key.
        </p>
      </section>
    </div>
  );
}
