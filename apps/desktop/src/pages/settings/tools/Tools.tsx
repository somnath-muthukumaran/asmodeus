// What agents may reach and run in an app. The server and the closed space hold
// the rules. This page only shows and changes them.
import { may, type ToolRules } from "@asmodeus/contracts";
import {
  Button,
  Choice,
  Flag,
  Icon,
  LinkButton,
  PageHead,
  PickMenu,
  SettingsGroup,
  SettingsRow,
  Switch,
  TextList,
} from "@asmodeus/ui";
import type { ReactNode } from "react";
import { useLoaded, useSession } from "../../../lib/session.ts";
import { useApps } from "../../../parts/apps.ts";
import { useParts } from "../../../parts/context.ts";
import { ListState } from "../../../parts/ListState.tsx";
import { useRun } from "../../home/useRun.ts";
import styles from "../Settings.module.css";
import own from "./Tools.module.css";
import {
  always,
  alwaysProtected,
  clash,
  closesAll,
  type Internet,
  internet,
  type List,
  lists,
  risk,
  summary,
  tools,
} from "./words.ts";

export function Tools() {
  const { back } = useParts();
  const { apps, app, open } = useApps();
  const shown = app ?? (apps.length === 1 ? apps[0] : undefined);
  const pick = apps.length > 1 && (
    <PickMenu
      title="App"
      options={apps.map(({ id, name }) => ({ value: id, label: name }))}
      value={shown?.id}
      onPick={open}
      trigger={
        <Button aria-label={`App: ${shown?.name ?? "choose"}`}>
          {shown?.name ?? "Choose an app"}
          <Icon name="chevron" />
        </Button>
      }
    />
  );
  if (shown) {
    return <OfApp key={shown.id} id={shown.id} name={shown.name} pick={pick} />;
  }
  return (
    <div className={styles.page}>
      <PageHead title="Tools and isolation" {...(back && { back })} />
      <ListState
        total={0}
        empty={
          apps.length
            ? {
                title: "Which app is it about?",
                text: "Each app has its own rules.",
                action: pick,
              }
            : { title: "There is no app yet" }
        }
      >
        {null}
      </ListState>
    </div>
  );
}

function OfApp({
  id,
  name,
  pick,
}: {
  id: string;
  name: string;
  pick: ReactNode;
}) {
  const { me, back, ask, done, go } = useParts();
  const { api, connection } = useSession();
  const { busy, refused, run } = useRun();
  const path = `/apps/${id}/tool-rules`;
  const { data: rules, error, reload } = useLoaded<ToolRules>(path, ["app"]);
  const edits = may(me, "settings", "edit");
  const fixed = !edits || busy || !!connection.wait;

  const put = async (before: ToolRules, after: ToolRules) => {
    const now = await api.request<ToolRules>(path, {
      method: "PUT",
      body: { before, after },
    });
    reload();
    return now;
  };
  const change = async (after: ToolRules, said: string) => {
    if (!rules) return;
    const now = await put(rules, after);
    done(said, async () => {
      await put(now, rules);
    });
  };

  const toInternet = (value: Internet) => {
    if (!rules) return;
    const next = { ...rules, internet: value };
    if (value === "any") {
      ask({
        title: "Let agents ask for any website?",
        text: `Each website still asks a person first. After a yes, an agent in ${name} could send code or data there. Protected files stay unreadable.`,
        confirmLabel: "Let them ask",
        danger: true,
        run: () => change(next, `Agents in ${name} can ask for any website.`),
      });
      return;
    }
    run(() =>
      change(
        next,
        value === "none"
          ? `Agents in ${name} reach nothing on the internet.`
          : `Agents in ${name} reach the internet only to install parts of software.`,
      ),
    );
  };

  const protect = (pattern: string) => {
    if (!rules) return undefined;
    if (closesAll(pattern)) return "This would close every file.";
    if (rules.protectedFiles.includes(pattern)) return "It is protected.";
    run(() =>
      change(
        { ...rules, protectedFiles: [...rules.protectedFiles, pattern] },
        `${pattern} is protected.`,
      ),
    );
    return undefined;
  };
  const unprotect = (pattern: string) =>
    rules &&
    ask({
      title: `Stop protecting ${pattern}?`,
      text: "Agents can read and change these files from their next step.",
      confirmLabel: "Stop protecting it",
      danger: true,
      run: () =>
        change(
          {
            ...rules,
            protectedFiles: rules.protectedFiles.filter((p) => p !== pattern),
          },
          `${pattern} is not protected any more.`,
        ),
    });

  const commands = (list: List, all: string[]) => ({
    ...(rules as ToolRules),
    commands: { ...(rules as ToolRules).commands, [list]: all },
  });
  const add = (list: List, title: string, command: string) => {
    if (!rules) return undefined;
    const why = clash(rules.commands, list, command);
    if (why) return why;
    run(() =>
      change(
        commands(list, [...rules.commands[list], command]),
        `“${command}” is on “${title}”.`,
      ),
    );
    return undefined;
  };
  const take = (list: List, title: string, command: string) => {
    if (!rules) return;
    const off = () =>
      change(
        commands(
          list,
          rules.commands[list].filter((one) => one !== command),
        ),
        `“${command}” is taken off “${title}”.`,
      );
    if (list === "run") {
      run(off);
      return;
    }
    ask({
      title: `Take “${command}” off “${title}”?`,
      text: risk(list, command),
      confirmLabel: "Take it off",
      danger: true,
      run: off,
    });
  };

  const turn = (tool: string, on: boolean) => {
    if (!rules) return;
    const off = (rules.toolsOff ?? []).filter((one) => one !== tool);
    const next = { ...rules, toolsOff: on ? off : [...off, tool] };
    if (on) {
      run(() => change(next, `${tool} is on for ${name}.`));
      return;
    }
    ask({
      title: `Turn off ${tool}?`,
      text: `Agents in ${name} add no new parts of software from their next step, and nobody is asked about it. What the code names already is still installed.`,
      confirmLabel: `Turn off ${tool}`,
      run: () => change(next, `${tool} is off for ${name}.`),
    });
  };

  return (
    <div className={styles.page}>
      <PageHead
        title="Tools and isolation"
        {...(rules && { text: summary(rules.internet) })}
        {...(back && { back })}
        actions={pick}
      />
      <ListState
        loading={!rules && !error}
        error={error}
        onRetry={reload}
        total={rules && 1}
        empty={{ title: "No rules" }}
        viewOnly={edits ? undefined : "settings"}
        offline={connection.state !== "online"}
      >
        {rules && (
          <div className={styles.scroll}>
            <div className={styles.detail}>
              {refused && (
                <p className={styles.refused} role="alert">
                  {refused}
                </p>
              )}
              <div className={own.two}>
                <SettingsGroup heading="Always on, for every agent">
                  {always.map((one) => (
                    <SettingsRow
                      key={one.name}
                      label={one.name}
                      text={one.text}
                    >
                      <Flag tone="good" word="Always on" />
                    </SettingsRow>
                  ))}
                </SettingsGroup>
                <Choice
                  label="What agents can reach on the internet"
                  options={internet.map(({ value, label, line }) => ({
                    value,
                    label,
                    lines: [line],
                  }))}
                  value={rules.internet}
                  disabled={fixed}
                  onValueChange={(value) => toInternet(value as Internet)}
                />
              </div>
              <TextList
                heading="Protected files"
                text="Never read or written by any agent"
                lines={rules.protectedFiles.map((text) => ({
                  text,
                  ...(alwaysProtected.includes(text) && { fixed: "Always" }),
                }))}
                emptyText="None"
                addLabel="Add a pattern"
                disabled={fixed}
                {...(edits && { onAdd: protect, onRemove: unprotect })}
              />
              <div className={styles.intro}>
                <h2 className={styles.heading}>Commands</h2>
                <p className={styles.small}>
                  When a command is on more than one list, Never wins. These
                  lists are a help. What protects you is the closed space.
                </p>
              </div>
              <div className={own.three}>
                {lists.map(({ key, name: title, text }) => (
                  <TextList
                    key={key}
                    heading={title}
                    text={text}
                    lines={rules.commands[key].map((one) => ({ text: one }))}
                    emptyText="None"
                    addLabel="Add a command"
                    disabled={fixed}
                    {...(edits && {
                      onAdd: (one: string) => add(key, title, one),
                      onRemove: (one: string) => take(key, title, one),
                    })}
                  />
                ))}
              </div>
              <SettingsGroup heading="Connected tools">
                {tools.map((tool) => (
                  <SettingsRow
                    key={tool.name}
                    label={tool.name}
                    text={`${tool.text}${/[.]$/.test(tool.text) ? "" : "."} Used by ${tool.usedBy}.`}
                  >
                    {tool.fixed ? (
                      <Flag tone="good" word="Always on" />
                    ) : (
                      <Switch
                        label={tool.name}
                        hideLabel
                        checked={!rules.toolsOff?.includes(tool.name)}
                        disabled={fixed}
                        onCheckedChange={(on) => turn(tool.name, on)}
                      />
                    )}
                  </SettingsRow>
                ))}
              </SettingsGroup>
              <p className={styles.small}>
                A change holds from the next step of each task.{" "}
                <LinkButton
                  onClick={() =>
                    go(`/settings/activity?kind=settings&app=${id}`)
                  }
                >
                  Changes to these rules
                </LinkButton>
              </p>
            </div>
          </div>
        )}
      </ListState>
    </div>
  );
}
