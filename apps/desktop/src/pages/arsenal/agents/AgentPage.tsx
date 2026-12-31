// One agent: its model size, effort, skills, tools and instructions, and how
// it was set up before.
import {
  type AgentSetup,
  type AgentSize,
  type AiTeam,
  type AiTeamChange,
  agentDefaults,
  type Effort,
  may,
  type PersonShort,
  type TeamAgent,
} from "@asmodeus/contracts";
import {
  Button,
  Flag,
  Fold,
  PickMenu,
  SettingsGroup,
  SettingsRow,
  Switch,
  Tabs,
  Written,
} from "@asmodeus/ui";
import { useLoaded } from "../../../lib/session.ts";
import { useParts } from "../../../parts/context.ts";
import { nameOf } from "../../../parts/decision/state.ts";
import { useTechnical } from "../../../parts/technical.tsx";
import { modelName } from "../../running/rows.ts";
import styles from "./AiTeam.module.css";
import {
  baseOf,
  type Draft,
  effortName,
  efforts,
  full,
  history,
  isChanged,
  modelFor,
  sameSetup,
  sizeName,
  sizes,
  skillsFor,
  stagesOf,
  toolRisk,
  toolsFor,
  withSetup,
} from "./words.ts";

const day = (at: string) =>
  new Date(at).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

export function AgentPage({
  team,
  agent,
  draft,
  onChange,
  tab,
  onTab,
  busy,
  run,
  put,
}: {
  team: AiTeam;
  agent: TeamAgent;
  draft: Draft;
  onChange: (draft: Draft) => void;
  tab: string;
  onTab: (tab: string) => void;
  busy: boolean;
  run: (work: () => Promise<void>) => void;
  put: (change: AiTeamChange) => Promise<void>;
}) {
  const { me, ask, done } = useParts();
  const base = baseOf(agent);
  const setup = draft.agents[agent.key]?.setup ?? agent.setup;
  const edits = {
    models: may(me, "models", "edit"),
    skills: may(me, "skills", "edit"),
    tools: may(me, "tools", "edit"),
  };
  const set = (next: AgentSetup) => onChange(withSetup(draft, agent, next));

  // Only what the person may change goes back.
  const resettable: AgentSetup = {
    ...(!edits.models && {
      ...(setup.size && { size: setup.size }),
      ...(setup.effort && { effort: setup.effort }),
    }),
    ...(!edits.skills && setup.skills && { skills: setup.skills }),
    ...(!edits.tools && setup.tools && { tools: setup.tools }),
  };
  const reset = () =>
    ask({
      title: `Reset ${agent.name}?`,
      text: "Its model, effort, skills and tools go back to what is built in, as far as you may change them. It holds after you save.",
      confirmLabel: "Reset",
      run: async () => set(resettable),
    });

  const off = agent.state === "off";
  const turn = () => {
    const change = async () => {
      await put({
        agents: [
          {
            key: agent.key,
            revision: agent.revision,
            setup: agent.setup,
            turnedOff: !off,
          },
        ],
      });
      done(
        off
          ? `${agent.name} gets work again.`
          : `${agent.name} is off. What runs is finished, and nothing new goes to it.`,
      );
    };
    if (off) run(change);
    else
      ask({
        title: `Turn off ${agent.name}?`,
        text: "What runs is finished. Nothing new goes to it until you turn it on again. It stays here.",
        confirmLabel: "Turn off",
        run: change,
      });
  };

  return (
    <div className={styles.content}>
      <div className={styles.head}>
        <div className={styles.intro}>
          <h2 className={styles.name}>
            {agent.name} {off && <Flag tone="neutral" word="Off" />}
          </h2>
          <p className={styles.text}>{base.does}</p>
          <p className={styles.note}>
            {agent.copyOf ? `A copy of ${base.name}. ` : ""}Works on:{" "}
            {stagesOf(base)}
          </p>
        </div>
        <div className={styles.buttons}>
          {!sameSetup(base, setup, resettable) && (
            <Button onClick={reset}>Reset this agent</Button>
          )}
          {agent.copyOf && edits.models && (
            <Button disabled={busy || !!draft.agents[agent.key]} onClick={turn}>
              {off ? "Turn on" : "Turn off"}
            </Button>
          )}
        </div>
      </div>
      <Tabs
        label="Agent"
        value={tab === "instructions" && agent.instructions ? tab : "setup"}
        onValueChange={onTab}
        tabs={[
          {
            value: "setup",
            label: "Setup",
            content: (
              <div className={styles.part}>
                <Setup
                  team={team}
                  agent={agent}
                  draft={draft}
                  setup={setup}
                  edits={edits}
                  set={set}
                />
                {agent.versions && (
                  <Versions
                    agent={agent}
                    pending={!!draft.agents[agent.key]}
                    mayRestore={edits.models && edits.skills && edits.tools}
                    busy={busy}
                    run={run}
                    put={put}
                  />
                )}
              </div>
            ),
          },
          ...(agent.instructions
            ? [
                {
                  value: "instructions",
                  label: "Instructions",
                  content: (
                    <div className={styles.part}>
                      <Written text={agent.instructions} />
                    </div>
                  ),
                },
              ]
            : []),
        ]}
      />
    </div>
  );
}

function Setup({
  team,
  agent,
  draft,
  setup,
  edits,
  set,
}: {
  team: AiTeam;
  agent: TeamAgent;
  draft: Draft;
  setup: AgentSetup;
  edits: { models: boolean; skills: boolean; tools: boolean };
  set: (setup: AgentSetup) => void;
}) {
  const { me, ask } = useParts();
  const [technical] = useTechnical();
  const base = baseOf(agent);
  const now = full(base, setup);
  const saved = full(base, agent.setup);

  const sizeLine = () => {
    if (now.size === "one_above_writer") {
      return "Fresh eyes need at least as good a model as the one that wrote.";
    }
    if (now.size === "by_ticket") {
      return "The Planner says how large each ticket is.";
    }
    const model = modelFor(
      team,
      draft,
      sizes.find((one) => one.key === now.size)?.key ?? "standard",
    );
    return model
      ? `${modelName(model.model, technical)} does this size now.`
      : "";
  };

  const skills = skillsFor(base).map((skill) => ({
    ...skill,
    on: now.skills.includes(skill.key),
    usual: base.skills.includes(skill.key) || saved.skills.includes(skill.key),
  }));
  const skillRow = (skill: (typeof skills)[number]) => (
    <SettingsRow
      key={skill.key}
      label={technical ? skill.key : skill.name}
      text={skill.about}
    >
      {skill.always ? (
        <Flag tone="good" word="Always on" />
      ) : (
        <Switch
          label={skill.name}
          hideLabel
          checked={skill.on}
          disabled={!edits.skills}
          onCheckedChange={(on) =>
            set({
              ...setup,
              skills: on
                ? [...now.skills, skill.key]
                : now.skills.filter((one) => one !== skill.key),
            })
          }
        />
      )}
    </SettingsRow>
  );
  const more = skills.filter((skill) => !skill.usual && !skill.always);

  const giveTool = (name: string, on: boolean) => {
    const next = () =>
      set({
        ...setup,
        tools: on
          ? [...now.tools, name]
          : now.tools.filter((one) => one !== name),
      });
    if (!on || saved.tools.includes(name)) {
      next();
      return;
    }
    ask({
      title: `Give “${name}” to ${agent.name}?`,
      text: `${toolRisk(name)} It holds after you save.`,
      confirmLabel: "Give it",
      danger: true,
      run: async () => next(),
    });
  };

  return (
    <>
      {isChanged(base, setup) && (
        <p className={styles.note}>This agent differs from what is built in.</p>
      )}
      {may(me, "models", "view") && (
        <SettingsGroup heading="Model">
          <SettingsRow label="Size" text={sizeLine()}>
            {edits.models && base.size !== "one_above_writer" ? (
              <PickMenu
                title={`Size of model for ${agent.name}`}
                options={[
                  ...(base.size === "by_ticket" ? ["by_ticket"] : []),
                  ...sizes.map((one) => one.key),
                ].map((size) => ({ value: size, label: sizeName(size) }))}
                value={now.size}
                onPick={(size) => set({ ...setup, size: size as AgentSize })}
                trigger={
                  <Button aria-label={`Size: ${sizeName(now.size)}`}>
                    {sizeName(now.size)}
                  </Button>
                }
              />
            ) : (
              <span>{sizeName(now.size)}</span>
            )}
          </SettingsRow>
          <SettingsRow
            label="Effort"
            text={efforts.find((one) => one.value === now.effort)?.line ?? ""}
          >
            {edits.models ? (
              <PickMenu
                title={`Effort of ${agent.name}`}
                options={efforts.map(({ value, label }) => ({ value, label }))}
                value={now.effort}
                onPick={(effort) => set({ ...setup, effort: effort as Effort })}
                trigger={
                  <Button aria-label={`Effort: ${effortName(now.effort)}`}>
                    {effortName(now.effort)}
                  </Button>
                }
              />
            ) : (
              <span>{effortName(now.effort)}</span>
            )}
          </SettingsRow>
        </SettingsGroup>
      )}
      {may(me, "skills", "view") && (
        <>
          <SettingsGroup heading="Skills">
            {skills
              .filter((skill) => skill.usual || skill.always)
              .map(skillRow)}
          </SettingsGroup>
          {more.length > 0 && (
            <Fold
              title="More skills"
              count={{ count: more.length, label: `${more.length} more` }}
            >
              <SettingsGroup>{more.map(skillRow)}</SettingsGroup>
            </Fold>
          )}
        </>
      )}
      {may(me, "tools", "view") && (
        <SettingsGroup heading="Tools">
          {toolsFor().map((tool) => {
            const closed = team.toolsOff.includes(tool.name);
            return (
              <SettingsRow
                key={tool.name}
                label={tool.name}
                text={
                  closed
                    ? "Off for the whole app, in Tools and isolation"
                    : tool.about
                }
              >
                {tool.always ? (
                  <Flag tone="good" word="Always on" />
                ) : (
                  <Switch
                    label={tool.name}
                    hideLabel
                    checked={now.tools.includes(tool.name) && !closed}
                    disabled={!edits.tools || closed}
                    onCheckedChange={(on) => giveTool(tool.name, on)}
                  />
                )}
              </SettingsRow>
            );
          })}
        </SettingsGroup>
      )}
    </>
  );
}

function Versions({
  agent,
  pending,
  mayRestore,
  busy,
  run,
  put,
}: {
  agent: TeamAgent;
  pending: boolean;
  mayRestore: boolean;
  busy: boolean;
  run: (work: () => Promise<void>) => void;
  put: (change: AiTeamChange) => Promise<void>;
}) {
  const { me, done } = useParts();
  const people = useLoaded<PersonShort[]>("/people", ["person"]).data ?? [];
  const base = baseOf(agent);
  const rows = history(base, agent.versions ?? []);
  const restore = (number: number, setup: AgentSetup) =>
    run(async () => {
      await put({
        agents: [
          {
            key: agent.key,
            revision: agent.revision,
            setup,
            restored: number,
          },
        ],
      });
      done(
        number
          ? `${agent.name} works as in version ${number} again. New tasks use it.`
          : `${agent.name} works as it is built in again. New tasks use it.`,
      );
    });
  return (
    <SettingsGroup heading="History">
      {rows.map((row, at) => (
        <SettingsRow
          key={row.number}
          label={row.number ? `Version ${row.number}: ${row.text}` : row.text}
          text={
            row.byId && row.at
              ? `${nameOf(row.byId, people, me.person.id)}, ${day(row.at)}`
              : ""
          }
        >
          {at === 0 ? (
            <Flag tone="good" word="In use" />
          ) : sameSetup(base, row.setup, agent.setup) ? (
            <span className={styles.note}>Same setup</span>
          ) : (
            mayRestore && (
              <Button
                aria-label={
                  row.number
                    ? `Restore version ${row.number}`
                    : "Restore the built-in setup"
                }
                title={
                  pending ? "Save or discard your changes first" : undefined
                }
                disabled={busy || pending}
                onClick={() => restore(row.number, row.setup)}
              >
                Restore
              </Button>
            )
          )}
        </SettingsRow>
      ))}
    </SettingsGroup>
  );
}

/** Asmodeus itself. It is always there and has nothing to change. */
export function BuiltIn({ models }: { models: boolean }) {
  const { name, does, size, sizeForAnswers } = agentDefaults.builtIn;
  return (
    <div className={styles.content}>
      <div className={styles.intro}>
        <h2 className={styles.name}>{name}</h2>
        <p className={styles.text}>{does}</p>
      </div>
      {models && (
        <SettingsGroup heading="Model">
          <SettingsRow label="Sorting messages">
            <span>{sizeName(size)}</span>
          </SettingsRow>
          <SettingsRow label="Answering questions">
            <span>{sizeName(sizeForAnswers)}</span>
          </SettingsRow>
        </SettingsGroup>
      )}
      <p className={styles.note}>
        It is built in. Its models are those of the sizes under Models.
      </p>
    </div>
  );
}
