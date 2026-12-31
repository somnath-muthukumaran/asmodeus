// One table: what each role can see and change, and who can say yes. It works
// at once, for everyone with the role.
import {
  type AccessChange,
  type AccessChanges,
  type AccessTable,
  type App,
  type AppShort,
  accessDefaults,
  type DecisionKind,
  type DecisionRuleChange,
  decisionDefaults,
  type Level,
  levelOfRole,
  may,
  type Role,
  type RoleRule,
} from "@asmodeus/contracts";
import { Button, LevelTable, LinkButton, PickMenu } from "@asmodeus/ui";
import { useState } from "react";
import { roleNames, whoCan } from "../../../../app/words.ts";
import { useSession } from "../../../../lib/session.ts";
import { useApps } from "../../../../parts/apps.ts";
import { useParts } from "../../../../parts/context.ts";
import { useRun } from "../../../home/useRun.ts";
import styles from "../../Settings.module.css";
import {
  back,
  changesOf,
  columns,
  levelsOf,
  onOff,
  resets,
  ruleOf,
  ruleResets,
  said,
  usual,
} from "./words.ts";

const work =
  "View: reads it, and works on what they own. Edit: also changes the work of others.";
const groups = [...new Set(accessDefaults.features.map((one) => one.group))];

export function Permissions() {
  const { me, ask, done } = useParts();
  const { api, connection } = useSession();
  const { apps, app: current } = useApps();
  const { busy, refused, run } = useRun();
  const [picked, setPicked] = useState<string>();
  const app = apps.find((one) => one.id === picked) ?? current ?? apps[0];
  const table = me.access;
  const edits = may(me, "people", "edit");
  const owner = me.person.roles.includes("owner");
  const open = columns.filter(
    (role) => edits && (owner || !me.person.roles.includes(role)),
  );
  const still = busy || !!connection.wait;

  const put = (changes: AccessChange[]) =>
    api.request<AccessTable>("/access", {
      method: "PUT",
      body: { changes } satisfies AccessChanges,
    });
  const rule = (of: AppShort, revision: number, kind: string, next: RoleRule) =>
    api.request<App>(
      `/apps/${encodeURIComponent(of.id)}/decision-rules/${kind}`,
      {
        method: "PUT",
        body: { revision, ...next } satisfies DecisionRuleChange,
      },
    );
  /** One after the other, because each one starts from the one before. */
  const rules = async (
    of: AppShort,
    revision: number,
    all: { kind: DecisionKind; next: RoleRule }[],
  ) => {
    let at = revision;
    for (const one of all) {
      at = (await rule(of, at, one.kind, one.next)).revision;
    }
    return at;
  };

  const change = (one: AccessChange) =>
    run(async () => {
      const after = await put([one]);
      done(said(one, table, after), async () => {
        await put(back(table, after));
      });
    });

  const decide = (kind: string, role: Role, on: boolean) => {
    const decision = decisionDefaults.decisions.find((d) => d.key === kind);
    if (!app || !decision) return;
    const now = ruleOf(app, decision);
    const next = on
      ? [...now.roles, role]
      : now.roles.filter((one) => one !== role);
    if (!next.length) {
      done("Someone must be able to decide this. Turn on another role first.");
      return;
    }
    run(async () => {
      const saved = await rule(app, app.revision, kind, {
        ...now,
        roles: next,
      });
      done(
        `${decision.name} in ${app.name}: ${roleNames[role]} ${on ? "can say yes now" : "no longer decides"}.`,
        async () => {
          await rule(app, saved.revision, kind, now);
        },
      );
    });
  };

  const reset = async (roles: readonly Role[], text: string) => {
    const access = resets(table, roles);
    const after = access.length ? await put(access) : table;
    const others = app ? ruleResets(app, roles) : [];
    const at = app ? await rules(app, app.revision, others) : 0;
    done(text, async () => {
      if (access.length) await put(back(table, after));
      if (app) {
        await rules(
          app,
          at,
          others.map(({ kind, now }) => ({ kind, next: now })),
        );
      }
    });
  };

  const changed = open.filter((role) => changesOf(table, app, role));
  return (
    <div className={styles.whole}>
      <div className={styles.level}>
        <p className={styles.text}>
          {edits
            ? "Give any role any access. A change works at once, for everyone with that role. The Owner always has full access."
            : `What each role can see and change. ${whoCan(table, "people", "edit")} can change it. The Owner always has full access.`}
        </p>
        {changed.length > 1 && (
          <Button
            disabled={still}
            onClick={() =>
              ask({
                title: "Reset all roles to the default access?",
                text: "Every change in this table goes back.",
                confirmLabel: "Reset all",
                run: () =>
                  reset(open, "All roles are back to the default access."),
              })
            }
          >
            Reset all to default
          </Button>
        )}
      </div>
      {edits && !owner && (
        <p className={styles.small}>
          Only the Owner changes the column of your own role.
        </p>
      )}
      {refused && (
        <p className={styles.refused} role="alert">
          {refused}
        </p>
      )}
      <LevelTable
        label="Permissions"
        titleHeader="Feature"
        columns={columns.map((role) => {
          const n = open.includes(role) ? changesOf(table, app, role) : 0;
          return {
            id: role,
            name: roleNames[role],
            ...(n && {
              action: (
                <LinkButton
                  disabled={still}
                  aria-label={`Reset ${roleNames[role]} to the default access`}
                  onClick={() =>
                    run(() =>
                      reset(
                        [role],
                        `${roleNames[role]} is back to the default access.`,
                      ),
                    )
                  }
                >
                  Reset {n}
                </LinkButton>
              ),
            }),
          };
        })}
        groups={[
          ...groups.map((title) => ({
            id: title,
            title,
            ...(title === "Work" && { note: work }),
            rows: accessDefaults.features
              .filter((feature) => feature.group === title)
              .map((feature) => ({
                id: feature.key,
                name: feature.name,
                ...(feature.editMeans && {
                  note: `Edit: ${feature.editMeans.charAt(0).toLowerCase()}${feature.editMeans.slice(1)}`,
                }),
                levels: levelsOf(feature),
                cells: columns.map((role) => {
                  const value = levelOfRole(table, role, feature.key);
                  return {
                    value,
                    changed: value !== usual(feature, role),
                    disabled: !!connection.wait || !open.includes(role),
                  };
                }),
              })),
          })),
          ...(app
            ? [
                {
                  id: "decisions",
                  title: `Decisions in ${app.name}`,
                  note: "Who can say yes. Each app has its own.",
                  action: apps.length > 1 && (
                    <PickMenu
                      title="Decisions of which app?"
                      value={app.id}
                      onPick={setPicked}
                      options={apps.map((one) => ({
                        value: one.id,
                        label: one.name,
                      }))}
                      trigger={<LinkButton>Another app</LinkButton>}
                    />
                  ),
                  rows: decisionDefaults.decisions.map((decision) => ({
                    id: `yes:${decision.key}`,
                    name: decision.name,
                    levels: onOff,
                    cells: columns.map((role) => {
                      const on = ruleOf(app, decision).roles.includes(role);
                      return {
                        value: on ? "on" : "off",
                        changed: on !== decision.roles.includes(role),
                        disabled: !!connection.wait || !open.includes(role),
                      };
                    }),
                  })),
                },
              ]
            : []),
        ]}
        onChange={(row, column, value) => {
          const role = column as Role;
          if (row.startsWith("yes:")) {
            decide(row.slice(4), role, value === "on");
          } else {
            change({
              feature: row as AccessChange["feature"],
              role,
              level: value as Level,
            });
          }
        }}
      />
    </div>
  );
}
