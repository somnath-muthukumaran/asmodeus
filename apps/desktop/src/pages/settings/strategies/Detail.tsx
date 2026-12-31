// One strategy: its stages, how it checks, its limits and its apps. Changes are
// kept on this computer until they are saved.
import {
  agentDefaults,
  fitStrategy,
  type GateMode,
  type StageDepth,
  type Strategy,
  type StrategyRow,
  strategyDefaults,
  strategyProblem,
} from "@asmodeus/contracts";
import {
  Button,
  Choice,
  NumberField,
  PageHead,
  PageState,
  Path,
  PickMenu,
  SaveBar,
  Switch,
  Table,
  Tabs,
  TextField,
} from "@asmodeus/ui";
import { type ReactNode, useState } from "react";
import { whoCan } from "../../../app/words.ts";
import { useDraft } from "../../../lib/drafts.ts";
import { useSession } from "../../../lib/session.ts";
import { useParts } from "../../../parts/context.ts";
import { useTechnical } from "../../../parts/technical.tsx";
import { useRun } from "../../home/useRun.ts";
import { Apps } from "./Apps.tsx";
import { Depth } from "./Depth.tsx";
import { Kind, StrategyFigures } from "./Preview.tsx";
import styles from "./Strategies.module.css";
import { pathOf, useSend } from "./useSend.ts";
import {
  about,
  alwaysOn,
  choices,
  gateModes,
  notDone,
  type StageLine,
  stageLines,
  tries,
} from "./words.ts";

/** Where the changes to a strategy are kept until they are saved. */
export const placeOf = (key: string) => `strategy/${key}`;

/** Where a problem can be solved. */
const tabOf = {
  name: "stages",
  stages: "stages",
  review: "quality",
  tests: "quality",
  reader: "quality",
  limits: "limits",
} as const;

const agentNames = (keys: string[], technical: boolean) =>
  keys
    .map((key) =>
      technical
        ? key
        : (agentDefaults.agents.find((a) => a.key === key)?.name ?? key),
    )
    .join(", ") || "No agent, plain code";

const same = (one: Strategy, other: Strategy) =>
  JSON.stringify(one) === JSON.stringify(other);

const listed = (names: string[]) => names.join(", ");

export function Detail({
  row,
  rows,
  careful,
  isDefault,
  edits,
  actions,
  tab,
  onTab,
  onBack,
}: {
  row: StrategyRow;
  rows: StrategyRow[];
  careful: StrategyRow | undefined;
  isDefault: boolean;
  edits: boolean;
  actions: ReactNode;
  tab: string;
  onTab: (tab: string) => void;
  onBack: () => void;
}) {
  const { me, ask, done } = useParts();
  const { connection } = useSession();
  const send = useSend();
  const { busy, refused, run } = useRun();
  const [technical, setTechnical] = useTechnical();
  const [leaving, setLeaving] = useState(false);
  const saved = row.strategy;
  const draft = useDraft<Strategy | null>(me.person.id, placeOf(row.key), null);
  const now = (edits && draft.value) || saved;
  const dirty = !same(now, saved);
  const problem = dirty ? strategyProblem(now) : undefined;
  const wait = connection.wait;

  const first = strategyDefaults.strategies[row.base] as Strategy;
  const mvp = strategyDefaults.strategies.mvp as Strategy;
  const usual = first.lands === "main" ? first : mvp;
  const change = (patch: Partial<Strategy>) => {
    const next = fitStrategy({ ...now, ...patch }, usual);
    draft.change(same(next, saved) ? null : next);
  };

  const save = async () => {
    await send("PUT", pathOf(row.key), now);
    draft.clear();
    done(`Saved ${now.name}.`, async () => {
      await send("PUT", pathOf(row.key), saved);
    });
    if (leaving) onBack();
  };
  const apps = (row.apps ?? []).map((app) => app.name);
  const shown = { ...row, strategy: now };
  const fixed = !edits || busy;

  const gateControl = (line: StageLine) => {
    const { gate } = line;
    if (!gate)
      return line.depth === "off" ? "Does not run" : "Goes on by itself";
    const accept = gate.key === "accept";
    if (accept && now.lands !== "main") {
      return (
        <span className={styles.gate}>
          <strong>{gate.name}</strong>
          {gate.text}
        </span>
      );
    }
    const pick = (value: string) =>
      accept
        ? change({ tries: value as Strategy["tries"] })
        : change({ gates: { ...now.gates, [gate.key]: value as GateMode } });
    return (
      <span className={styles.gate}>
        <strong>{gate.name}</strong>
        {fixed ? (
          gate.text
        ) : (
          <PickMenu
            title={gate.name}
            options={accept ? tries : gateModes}
            value={
              accept
                ? now.tries
                : now.gates[gate.key as keyof Strategy["gates"]]
            }
            onPick={pick}
            trigger={
              <Button aria-label={`${gate.name}: ${gate.text}`}>
                {gate.text}
              </Button>
            }
          />
        )}
      </span>
    );
  };

  /** What can be set in the table. The rest follows from the other tabs. */
  const setDepth = (line: StageLine): ((d: StageDepth) => void) | undefined => {
    if (fixed || now.lands !== "main") return undefined;
    switch (line.key) {
      case "tests":
      case "build":
      case "review":
      case "release":
        return undefined;
      case "testing":
        return (d) =>
          change({
            walk: ({ full: "every", light: "risky", off: "never" } as const)[d],
          });
    }
    return (d) => change({ stages: { ...now.stages, [line.key]: d } });
  };

  const stages = (
    <div className={styles.part}>
      <p className={styles.text}>
        Four stages can wait for {me.alone ? "your yes" : "a yes"}: What, Look,
        Plan and price, Try and accept. A ticket always stops and asks when it
        reaches its limit of ${now.ticketBudgetUSD}. A dot marks what differs
        from {careful?.strategy.name ?? "Production"}.
      </p>
      <Table
        caption="Stages"
        hideCaption
        columns={[
          { header: "Stage" },
          { header: "Runs" },
          { header: "Waits for a yes" },
          { header: "Agent" },
        ]}
        rows={stageLines(now, careful?.strategy).map((line) => ({
          id: line.key,
          cells: [
            <span key="stage" className={styles.stage}>
              <strong>
                {line.name}
                {line.differs && (
                  <span
                    role="img"
                    aria-label="Differs"
                    title={`Differs from ${careful?.strategy.name}`}
                    className={styles.differs}
                  />
                )}
              </strong>
              <span className={styles.small}>{line.note}</span>
            </span>,
            <Depth key="runs" line={line} onChange={setDepth(line)} />,
            gateControl(line),
            agentNames(line.agents, technical),
          ],
        }))}
      />
    </div>
  );

  const error = (part: string) =>
    problem?.part === part ? { error: problem.text } : {};
  const quality = (
    <div className={styles.part}>
      <div className={styles.columns}>
        <Choice
          label="Review of a normal ticket"
          options={choices.review}
          value={String(now.reviewers.normal)}
          disabled={fixed}
          onValueChange={(value) =>
            change({ reviewers: { ...now.reviewers, normal: Number(value) } })
          }
          {...error("review")}
        />
        <Choice
          label="Testing"
          options={choices.tests}
          value={now.tests}
          disabled={fixed}
          onValueChange={(value) =>
            change({ tests: value as Strategy["tests"] })
          }
          {...error("tests")}
        />
        <Choice
          label="Where work lands"
          options={choices.lands}
          value={now.lands}
          disabled={fixed}
          onValueChange={(value) =>
            change({ lands: value as Strategy["lands"] })
          }
        />
        {now.lands === "main" && (
          <Choice
            label="A second reader for documents"
            options={choices.reader}
            value={now.documentReader}
            disabled={fixed}
            onValueChange={(value) =>
              change({ documentReader: value as Strategy["documentReader"] })
            }
            {...error("reader")}
          />
        )}
      </div>
      <section
        className={styles.part}
        aria-label="Always on, in every strategy"
      >
        <h2 className={styles.heading}>Always on, in every strategy</h2>
        <ul className={styles.always}>
          {alwaysOn.map((text) => (
            <li key={text}>{text}</li>
          ))}
        </ul>
      </section>
    </div>
  );

  const limits = (
    <div className={styles.part}>
      <p className={styles.text}>
        The size of a job decides which model works on it: small, standard or
        strong. You choose the models in Arsenal.
      </p>
      <div className={styles.numbers}>
        <NumberField
          label="Limit for a ticket, in dollars"
          hint="A ticket and an idea stop and ask when their money is used up, also when stages go on by themselves."
          value={now.ticketBudgetUSD}
          min={1}
          max={1000}
          disabled={fixed}
          onValueChange={(ticketBudgetUSD) => change({ ticketBudgetUSD })}
        />
        <NumberField
          label="Agents at once"
          hint="Work that has no free place waits."
          value={now.copiesAtOnce}
          min={1}
          max={20}
          disabled={fixed}
          onValueChange={(copies) =>
            change({ copiesAtOnce: Math.round(copies) })
          }
        />
      </div>
    </div>
  );

  const body = (
    <div className={styles.detail}>
      <span className={styles.flags}>
        <Kind row={row} isDefault={isDefault} />
      </span>
      {now.custom && edits && (
        <TextField
          label="Name"
          value={now.name}
          disabled={busy}
          onChange={(event) => change({ name: event.target.value })}
          {...error("name")}
        />
      )}
      <p className={styles.text}>{about(shown)}</p>
      <p className={styles.text}>
        <strong>What it does not do:</strong> {notDone(now)}
      </p>
      <StrategyFigures row={shown} careful={careful} />
      <p className={styles.small}>
        {apps.length === 0
          ? "No app follows it yet. Move one here from the Apps tab."
          : `${apps.length === 1 ? "1 app follows" : `${apps.length} apps follow`} it: ${listed(apps)}. Changes apply to new work in ${apps.length === 1 ? "it" : "them"} after you save.`}
      </p>
      <Tabs
        label="Strategy settings"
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
          { value: "stages", label: "Stages", content: stages },
          { value: "quality", label: "Quality", content: quality },
          { value: "limits", label: "Limits", content: limits },
          {
            value: "apps",
            label: "Apps",
            count: apps.length,
            content: <Apps row={row} rows={rows} edits={edits} dirty={dirty} />,
          },
        ].map((one) => ({
          ...one,
          ...(problem &&
            tabOf[problem.part] === one.value && {
              start: <span className={styles.wrong} />,
            }),
        }))}
      />
    </div>
  );

  const effect = apps.length
    ? `Applies to new work in ${listed(apps)} after you save. Running work keeps what it started with.`
    : "No app follows it yet, so nothing changes until one is moved here.";
  const wrong = problem
    ? `${problem.text}${tab === tabOf[problem.part] ? "" : ` Change it under ${tabOf[problem.part] === "quality" ? "Quality" : tabOf[problem.part] === "limits" ? "Limits" : "Stages"}.`}`
    : (refused ??
      (draft.kept
        ? undefined
        : "This computer does not keep the changes. Save them before you leave."));

  return (
    <div className={styles.page}>
      <div className={styles.path}>
        <Path
          steps={[
            {
              label: "Strategies",
              onClick: () => (dirty ? setLeaving(true) : onBack()),
            },
            { label: saved.name },
          ]}
        />
      </div>
      <PageHead
        title={saved.name}
        actions={
          <>
            {row.edited && edits && (
              <Button
                disabled={!!wait}
                onClick={() =>
                  ask({
                    title: `Reset ${saved.name} to its first form?`,
                    text: `Everything that was changed in ${saved.name} is taken back. Work already running keeps what it started with.`,
                    confirmLabel: "Reset",
                    danger: true,
                    run: async () => {
                      await send("POST", `${pathOf(row.key)}/reset`);
                      draft.clear();
                      done(
                        `Reset ${saved.name} to the built-in version.`,
                        async () => {
                          await send("PUT", pathOf(row.key), saved);
                        },
                      );
                    },
                  })
                }
              >
                Reset to built-in
              </Button>
            )}
            {actions}
          </>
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
      {dirty && (
        <SaveBar
          title={
            leaving
              ? `Leave ${saved.name} with unsaved changes?`
              : `Unsaved changes to ${saved.name}`
          }
          text={
            wrong ??
            (wait
              ? `Not saved yet. ${wait}. Your changes are kept.`
              : leaving
                ? "They are kept on this computer until you save or discard them."
                : effect)
          }
          tone={wrong ? "bad" : undefined}
        >
          {leaving && (
            <Button
              onClick={() => {
                done(`Your changes to ${saved.name} are kept as a draft.`);
                onBack();
              }}
            >
              Leave for now
            </Button>
          )}
          {leaving && (
            <Button onClick={() => setLeaving(false)}>Keep editing</Button>
          )}
          <Button
            disabled={busy}
            onClick={() => {
              draft.clear();
              done(`The changes to ${saved.name} are thrown away.`);
              if (leaving) onBack();
            }}
          >
            Discard
          </Button>
          <Button
            variant="main"
            busy={busy}
            disabled={!!problem || !!wait}
            onClick={() => run(save)}
          >
            Save
          </Button>
        </SaveBar>
      )}
    </div>
  );
}
