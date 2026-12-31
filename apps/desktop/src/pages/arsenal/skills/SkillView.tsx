// One skill: its text, its sample tasks, its history, and who uses it.
import type {
  AiTeam,
  PersonShort,
  SkillChange,
  SkillPage,
  SkillVersion,
  TeamAgent,
} from "@asmodeus/contracts";
import {
  Button,
  ComparedText,
  Flag,
  IconButton,
  LinkButton,
  Menu,
  PageHead,
  PageState,
  PickMenu,
  SettingsGroup,
  SettingsRow,
  Switch,
  Tabs,
  TextField,
  Written,
} from "@asmodeus/ui";
import { useState } from "react";
import { useDraft } from "../../../lib/drafts.ts";
import { useLoaded, useSession } from "../../../lib/session.ts";
import { useParts } from "../../../parts/context.ts";
import { nameOf } from "../../../parts/decision/state.ts";
import { useTechnical } from "../../../parts/technical.tsx";
import { useRun } from "../../home/useRun.ts";
import styles from "../agents/AiTeam.module.css";
import {
  baseOf,
  clean,
  type Draft,
  day,
  full,
  isAdded,
  nothing,
  onto,
} from "../agents/words.ts";
import { Ask } from "../instructions/Ask.tsx";
import { toCompare } from "../instructions/sections.ts";
import { Fields, Suggested } from "./NewSkill.tsx";
import {
  agentNames,
  listed,
  mayChange,
  rightFirst,
  stateFlag,
  toSamples,
} from "./words.ts";

type Edited = {
  revision: number;
  name: string;
  when: string;
  text: string;
  samples: string;
  note: string;
};

export function SkillView({
  appId,
  skill,
  team,
  reloadTeam,
  back,
  onCopy,
  onGone,
}: {
  appId: string;
  skill: string;
  team: TeamAgent[];
  reloadTeam: () => void;
  back: { onClick: () => void; label: string };
  onCopy: () => void;
  onGone: () => void;
}) {
  const { me, ask, done } = useParts();
  const { api, connection } = useSession();
  const { busy, refused, run } = useRun();
  const [technical] = useTechnical();
  const path = `/apps/${appId}/skills/${skill}`;
  const {
    data: page,
    error,
    reload,
  } = useLoaded<SkillPage>(path, ["app", "skill", "agent"]);
  const people = useLoaded<PersonShort[]>("/people", ["person"]).data ?? [];
  const edited = useDraft<Edited | null>(
    me.person.id,
    `skill/${appId}/${skill}`,
    null,
  );
  const [tab, setTab] = useState("text");
  if (!page) {
    return (
      <div className={styles.page}>
        <PageHead title="Skill" back={back} />
        {error ? (
          <PageState
            kind="error"
            title="This skill does not open"
            text={error}
            action={<Button onClick={reload}>Try again</Button>}
          />
        ) : (
          <PageState kind="loading" title="Loading the skill" />
        )}
      </div>
    );
  }
  const { line, versions } = page;
  const own = line.source === "own";
  const isDraft = line.state === "draft";
  const edit = mayChange(me);
  const always = line.always.length > 0;
  const users = agentNames(line.agents, team);
  const wait = !!connection.wait;
  const now = edit && own ? edited.value : null;

  const put = async (change: SkillChange) => {
    const saved = await api.request<SkillPage>(path, {
      method: "PUT",
      body: change,
    });
    reload();
    return saved;
  };
  const same = {
    revision: line.revision,
    name: line.name,
    when: line.when,
    text: page.text,
    samples: page.samples,
  } satisfies SkillChange;
  const turn = (turnedOff: boolean) =>
    run(async () => {
      await api.request(`${path}/off`, { method: "PUT", body: { turnedOff } });
      reload();
      done(turnedOff ? "Off. New tasks do not use it." : "On again.");
    });
  const remove = () =>
    ask({
      title: isDraft ? `Throw ${line.name} away?` : `Delete ${line.name}?`,
      text: isDraft
        ? "Nobody else has seen it."
        : `${users.length ? `${listed(users)} ${users.length > 1 ? "lose" : "loses"} it with the next task. ` : ""}You can bring it back from Activity.`,
      confirmLabel: isDraft ? "Throw away" : "Delete",
      danger: true,
      run: async () => {
        await api.request(path, { method: "DELETE" });
        edited.clear();
        done(
          isDraft
            ? "The draft is thrown away."
            : "Deleted. You can bring it back from Activity.",
        );
        onGone();
      },
    });

  const by = versions.at(-1);
  const text = [
    line.when && `Used for: ${line.when}.`,
    own
      ? isDraft
        ? "A new skill. No agent uses it yet."
        : by &&
          `Version ${by.number}${me.alone ? "" : by.byId === me.person.id ? ", changed by you" : `, changed by ${nameOf(by.byId, people, me.person.id)}`}, ${day(by.at)}.`
      : always
        ? "Built in. It always comes with its work."
        : "Built in.",
  ]
    .filter(Boolean)
    .join(" ");

  const content = now ? (
    <Editor
      appId={appId}
      now={now}
      same={same}
      isDraft={isDraft}
      busy={busy}
      onChange={edited.change}
      onLeave={edited.clear}
      onSave={() =>
        run(async () => {
          const { note, samples, ...words } = now;
          await put({
            ...words,
            name: now.name.trim(),
            when: now.when.trim(),
            text: now.text.trim(),
            samples: toSamples(samples),
            ...(note.trim() && { note: note.trim() }),
          });
          edited.clear();
          done(
            isDraft
              ? "The draft is saved."
              : "Saved. New tasks use it from now on.",
          );
        })
      }
    />
  ) : (
    <div className={styles.part}>
      {page.text ? (
        <Written text={page.text} />
      ) : (
        <p className={styles.note}>Nothing is written yet.</p>
      )}
    </div>
  );

  return (
    <div className={styles.page}>
      <PageHead
        title={line.name}
        text={technical ? `${text} ${line.key}` : text}
        back={back}
        actions={
          <div className={styles.buttons}>
            <Flag {...stateFlag(line)} />
            {edit && own && !now && (
              <Button
                onClick={() => {
                  setTab("text");
                  edited.change({
                    ...same,
                    samples: page.samples.join("\n"),
                    note: "",
                  });
                }}
              >
                Edit
              </Button>
            )}
            {edit && isDraft && !now && (
              <Button
                variant="main"
                busy={busy}
                disabled={wait || !page.text || !line.when}
                title={
                  page.text && line.when
                    ? undefined
                    : "Say what it is used for, and write its text first."
                }
                onClick={() =>
                  run(async () => {
                    await put({ ...same, use: true });
                    done("Ready. Choose which agents get it.");
                  })
                }
              >
                Let agents use it
              </Button>
            )}
            {edit && (
              <Menu
                align="end"
                trigger={<IconButton icon="more" label="More for this skill" />}
                items={[
                  { label: "Make a copy", onSelect: onCopy },
                  ...(isDraft || always
                    ? []
                    : [
                        {
                          label:
                            line.state === "off" ? "Switch on" : "Switch off",
                          ...(line.state !== "off" && {
                            note: "Agents stop using it. The text stays",
                          }),
                          disabled: wait,
                          onSelect: () => turn(line.state !== "off"),
                        },
                      ]),
                  ...(own
                    ? [
                        {
                          label: isDraft ? "Throw away" : "Delete",
                          danger: true,
                          disabled: wait,
                          onSelect: remove,
                        },
                      ]
                    : []),
                ]}
              />
            )}
          </div>
        }
      />
      <div className={styles.split}>
        <div className={styles.scroll}>
          <div className={styles.content}>
            {refused && (
              <p className={styles.refused} role="alert">
                {refused}
              </p>
            )}
            <Tabs
              label="Skill"
              value={tab}
              onValueChange={setTab}
              tabs={[
                { value: "text", label: "Text", content },
                {
                  value: "tests",
                  label: "Tests",
                  content: (
                    <Samples samples={page.samples} mayWrite={edit && own} />
                  ),
                },
                ...(isDraft
                  ? []
                  : [
                      {
                        value: "history",
                        label: "History",
                        content: own ? (
                          <History
                            versions={versions}
                            people={people}
                            busy={busy || wait}
                            onRestore={
                              edit && !now
                                ? (version) =>
                                    ask({
                                      title: `Go back to version ${version.number}?`,
                                      text: `${users.length ? `${listed(users)} ${users.length > 1 ? "use" : "uses"} it with the next task. ` : ""}The newer text stays in the history.`,
                                      confirmLabel: "Restore",
                                      run: async () => {
                                        await put({
                                          revision: line.revision,
                                          name: version.name,
                                          when: version.when,
                                          text: version.text,
                                          samples: page.samples,
                                          restored: version.number,
                                        });
                                        done(
                                          `The text of version ${version.number} is in use again.`,
                                        );
                                      },
                                    })
                                : undefined
                            }
                          />
                        ) : (
                          <p className={styles.note}>
                            It is built in, and changes only with a new version
                            of Asmodeus. To change it, make a copy.
                          </p>
                        ),
                      },
                    ]),
              ]}
            />
          </div>
        </div>
        <aside className={styles.side} aria-label="Agents that use it">
          <Users
            appId={appId}
            page={page}
            team={team}
            onChanged={() => {
              reload();
              reloadTeam();
            }}
          />
        </aside>
      </div>
    </div>
  );
}

function Editor({
  appId,
  now,
  same,
  isDraft,
  busy,
  onChange,
  onLeave,
  onSave,
}: {
  appId: string;
  now: Edited;
  same: Required<
    Pick<SkillChange, "revision" | "name" | "when" | "text" | "samples">
  >;
  isDraft: boolean;
  busy: boolean;
  onChange: (now: Edited) => void;
  onLeave: () => void;
  onSave: () => void;
}) {
  const { ask, done } = useParts();
  const { connection } = useSession();
  const changed =
    now.name.trim() !== same.name ||
    now.when.trim() !== same.when ||
    now.text.trim() !== same.text ||
    toSamples(now.samples).join("\n") !== same.samples.join("\n");
  const whole =
    now.name.trim() && (isDraft || (now.when.trim() && now.text.trim()));
  return (
    <div className={styles.part}>
      {now.revision !== same.revision && (
        <div className={styles.section}>
          <p className={styles.refused} role="status">
            Somebody else changed this skill in the meantime. Your text is kept.
            Look at what differs before you save.
          </p>
          <ComparedText {...toCompare(same.text, now.text)} onlyChanges />
          <div>
            <Button
              onClick={() => onChange({ ...now, revision: same.revision })}
            >
              Go on with my text
            </Button>
          </div>
        </div>
      )}
      <Ask
        path={`/apps/${appId}/skills/words`}
        body={(text) => ({
          text,
          ...(now.text.trim() && { skill: now.text }),
        })}
        label="Let an agent change it"
        placeholder="Such as: also name the date"
        send="Suggest a change"
      >
        {(answer, close) => (
          <Suggested
            before={now.text}
            answer={answer}
            onTake={() => {
              onChange({ ...now, text: answer });
              close();
              done("It is in your text. Nothing is saved yet.", () =>
                onChange(now),
              );
            }}
            onLeave={close}
          />
        )}
      </Ask>
      <TextField
        label="Name"
        maxLength={80}
        value={now.name}
        onChange={(event) => onChange({ ...now, name: event.target.value })}
      />
      <Fields now={now} onChange={(part) => onChange({ ...now, ...part })} />
      {!isDraft && (
        <TextField
          label="What changed and why"
          hint="It stands in the history. You can leave it out."
          maxLength={300}
          value={now.note}
          onChange={(event) => onChange({ ...now, note: event.target.value })}
        />
      )}
      <div className={styles.buttons}>
        <Button
          onClick={() =>
            changed
              ? ask({
                  title: "Leave without saving?",
                  text: "Your changes are lost.",
                  confirmLabel: "Discard changes",
                  danger: true,
                  run: async () => onLeave(),
                })
              : onLeave()
          }
        >
          Cancel
        </Button>
        <Button
          variant="main"
          busy={busy}
          disabled={
            !changed ||
            !whole ||
            now.revision !== same.revision ||
            !!connection.wait
          }
          onClick={onSave}
        >
          Save
        </Button>
        {connection.wait && (
          <span className={styles.note}>
            {connection.wait}. Your text is kept.
          </span>
        )}
      </div>
    </div>
  );
}

function Samples({
  samples,
  mayWrite,
}: {
  samples: string[];
  mayWrite: boolean;
}) {
  return (
    <div className={styles.part}>
      <p className={styles.note}>Small tasks to try the skill with.</p>
      {samples.length ? (
        <SettingsGroup>
          {samples.map((one) => (
            <SettingsRow key={one} label={one} />
          ))}
        </SettingsGroup>
      ) : (
        <p>There are none yet.{mayWrite && " Write them with Edit."}</p>
      )}
    </div>
  );
}

function History({
  versions,
  people,
  busy,
  onRestore,
}: {
  versions: SkillVersion[];
  people: PersonShort[];
  busy: boolean;
  onRestore: ((version: SkillVersion) => void) | undefined;
}) {
  const { me } = useParts();
  const [open, setOpen] = useState<number>();
  return (
    <div className={styles.part}>
      <SettingsGroup>
        {versions.toReversed().map((one, i) => {
          const before = versions[one.number - 2];
          const what =
            one.note ??
            (one.restored
              ? `Went back to version ${one.restored}`
              : before
                ? "The text was changed"
                : "First version");
          return (
            <SettingsRow
              key={one.number}
              label={`Version ${one.number}${i ? "" : " · now"}`}
              text={`${what} · ${nameOf(one.byId, people, me.person.id)}, ${day(one.at)}`}
              {...(open === one.number &&
                before && {
                  below: (
                    <div className={styles.section}>
                      {(before.name !== one.name ||
                        before.when !== one.when) && (
                        <ComparedText
                          before={[
                            { id: "name", text: before.name },
                            { id: "when", text: before.when },
                          ]}
                          after={[
                            { id: "name", text: one.name },
                            { id: "when", text: one.when },
                          ]}
                          onlyChanges
                        />
                      )}
                      <ComparedText
                        {...toCompare(before.text, one.text)}
                        onlyChanges
                      />
                    </div>
                  ),
                })}
            >
              <div className={styles.buttons}>
                {before && (
                  <Button
                    aria-expanded={open === one.number}
                    aria-label={`Compare version ${one.number} with the one before`}
                    onClick={() =>
                      setOpen(open === one.number ? undefined : one.number)
                    }
                  >
                    Compare
                  </Button>
                )}
                {i > 0 && onRestore && (
                  <Button
                    aria-label={`Restore version ${one.number}`}
                    disabled={busy}
                    onClick={() => onRestore(one)}
                  >
                    Restore
                  </Button>
                )}
              </div>
            </SettingsRow>
          );
        })}
      </SettingsGroup>
    </div>
  );
}

/** Which agents have it. A switch here counts at once. */
function Users({
  appId,
  page: { line },
  team,
  onChanged,
}: {
  appId: string;
  page: SkillPage;
  team: TeamAgent[];
  onChanged: () => void;
}) {
  const { me, go, done } = useParts();
  const { api, connection } = useSession();
  const { busy, refused, run } = useRun();
  const collected = useDraft<Draft>(me.person.id, `arsenal/${appId}`, nothing);
  // One that was just taken away stays in the list, to give it back.
  const [seen, setSeen] = useState<string[]>([]);
  const agents = team.filter(isAdded);
  const has = (agent: TeamAgent) => line.agents.includes(agent.key);
  const shown = agents.filter((one) => has(one) || seen.includes(one.key));
  const others = agents.filter((one) => !shown.includes(one));
  const edit = mayChange(me);

  const give = (agent: TeamAgent, on: boolean) =>
    run(async () => {
      const base = baseOf(agent);
      const withIt = (setup: TeamAgent["setup"]) => {
        const { skills } = full(base, setup);
        return clean(base, {
          ...setup,
          skills: on
            ? [...new Set([...skills, line.key])]
            : skills.filter((one) => one !== line.key),
        });
      };
      const now = await api.request<AiTeam>(`/apps/${appId}/ai-team`, {
        method: "PUT",
        body: {
          agents: [
            {
              key: agent.key,
              revision: agent.revision,
              setup: withIt(agent.setup),
            },
          ],
        },
      });
      // What waits to be saved in AI team goes on from here.
      const waiting = collected.value.agents[agent.key];
      if (waiting) {
        collected.change(
          onto(
            {
              ...collected.value,
              agents: {
                ...collected.value.agents,
                [agent.key]: { ...waiting, setup: withIt(waiting.setup) },
              },
            },
            now,
            agent.key,
          ),
        );
      }
      setSeen((old) => [...old, agent.key]);
      onChanged();
      done(
        on
          ? `${agent.name} uses it from the next task on.`
          : `${agent.name} no longer uses it.`,
      );
    });

  return (
    <>
      <h2 className={styles.sideHead}>Agents that use it</h2>
      {line.state === "draft" ? (
        <p className={styles.note}>Agents can get it once it is in use.</p>
      ) : (
        <>
          {shown.length === 0 && <p className={styles.note}>No agent yet.</p>}
          {shown.map((agent) => {
            const fixed =
              line.always.includes(agent.key) ||
              (!!agent.copyOf && line.always.includes(agent.copyOf));
            return (
              <div key={agent.key} className={styles.user}>
                <div className={styles.intro}>
                  <LinkButton
                    onClick={() =>
                      go(
                        `/arsenal?${new URLSearchParams({ agent: agent.key })}`,
                      )
                    }
                  >
                    {agent.name}
                  </LinkButton>
                  <span className={styles.note}>
                    {fixed
                      ? "Needs it for its work"
                      : !has(agent)
                        ? "Does not use it"
                        : line.state === "off"
                          ? "Off for everyone"
                          : "Uses it"}
                  </span>
                </div>
                {!fixed && (
                  <Switch
                    label={`${agent.name} uses it`}
                    hideLabel
                    checked={has(agent)}
                    disabled={!edit || busy || !!connection.wait}
                    onCheckedChange={(on) => give(agent, on)}
                  />
                )}
              </div>
            );
          })}
          {edit && others.length > 0 && (
            <div>
              <PickMenu
                title="Give it to an agent"
                options={others.map(({ key, name }) => ({
                  value: key,
                  label: name,
                }))}
                onPick={(key) => {
                  const agent = others.find((one) => one.key === key);
                  if (agent) give(agent, true);
                }}
                trigger={
                  <Button disabled={busy || !!connection.wait}>
                    Give it to an agent
                  </Button>
                }
              />
            </div>
          )}
        </>
      )}
      {refused && (
        <p className={styles.refused} role="alert">
          {refused}
        </p>
      )}
      {line.state !== "draft" && (
        <p className={styles.note}>{rightFirst(line)}</p>
      )}
    </>
  );
}
