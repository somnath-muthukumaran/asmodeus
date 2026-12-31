// A new skill: described for an agent that writes it, written, or copied. It
// begins as a draft that no agent gets.
import type { SkillLine, SkillPage } from "@asmodeus/contracts";
import {
  Button,
  Choice,
  ComparedText,
  PageHead,
  PageState,
  PickMenu,
  TextArea,
  TextField,
} from "@asmodeus/ui";
import { useEffect, useState } from "react";
import { useDraft } from "../../../lib/drafts.ts";
import { useSession } from "../../../lib/session.ts";
import { useParts } from "../../../parts/context.ts";
import { useRun } from "../../home/useRun.ts";
import styles from "../agents/AiTeam.module.css";
import { Ask } from "../instructions/Ask.tsx";
import { toCompare } from "../instructions/sections.ts";
import { emptySkill, mayChange, toSamples } from "./words.ts";

const empty = {
  how: "describe",
  from: "",
  name: "",
  when: "",
  text: "",
  samples: "",
};

export function NewSkill({
  appId,
  skills,
  copy,
  back,
  onMade,
}: {
  appId: string;
  skills: SkillLine[];
  /** The skill to begin with. */
  copy: string | undefined;
  back: { onClick: () => void; label: string };
  onMade: (key: string) => void;
}) {
  const { me, done, ask } = useParts();
  const { api, connection } = useSession();
  const { busy, refused, run } = useRun();
  const draft = useDraft(me.person.id, `new-skill/${appId}`, empty);
  const now = draft.value;
  const [tried, setTried] = useState(false);
  const change = (part: Partial<typeof empty>) =>
    draft.change({ ...now, ...part });

  const copyOf = (key: string) =>
    run(async () => {
      const { line, text, samples } = await api.request<SkillPage>(
        `/apps/${appId}/skills/${key}`,
      );
      draft.change({
        how: "copy",
        from: key,
        name: `${line.name} (copy)`,
        when: line.when,
        text,
        samples: samples.join("\n"),
      });
    });
  const start = (key: string) => {
    if (!now.text.trim() || now.text === emptySkill || now.from) copyOf(key);
    else
      ask({
        title: "Take the text of the copy?",
        text: "What you wrote here is replaced.",
        confirmLabel: "Take the copy",
        run: async () => copyOf(key),
      });
  };
  // Once, for the skill that the address names.
  useEffect(() => {
    if (copy && copy !== now.from) start(copy);
  }, [copy]);

  if (!mayChange(me)) {
    return (
      <div className={styles.page}>
        <PageHead title="New skill" back={back} />
        <PageState
          kind="error"
          title="You may not add skills"
          text="You can read them in the library."
        />
      </div>
    );
  }
  const make = () => {
    setTried(true);
    if (!now.name.trim()) return;
    run(async () => {
      const made = await api.request<SkillPage>(`/apps/${appId}/skills`, {
        method: "POST",
        body: {
          name: now.name.trim(),
          when: now.when.trim(),
          text: now.text.trim(),
          samples: toSamples(now.samples),
        },
      });
      draft.clear();
      done("It is a draft. No agent gets it yet.");
      onMade(made.line.key);
    });
  };
  const from = skills.find((one) => one.key === now.from);
  return (
    <div className={styles.page}>
      <PageHead
        title="New skill"
        text="A skill is a written way of working. An agent reads it before it starts a task."
        back={back}
      />
      <div className={styles.scroll}>
        <div className={styles.content}>
          <Choice
            label="How do you want to start?"
            value={now.how}
            onValueChange={(how) =>
              change({
                how,
                ...(how === "write" &&
                  !now.text.trim() && { text: emptySkill }),
              })
            }
            options={[
              {
                value: "describe",
                label: "Describe it",
                lines: [
                  "An agent writes the first text. You change what is not right.",
                ],
              },
              {
                value: "write",
                label: "Write it yourself",
                lines: ["Start with four empty parts."],
              },
              {
                value: "copy",
                label: "Start from a copy",
                lines: ["Take a skill you have and change it."],
              },
            ]}
          />
          {now.how === "copy" && (
            <div>
              <PickMenu
                title="Which skill?"
                options={skills.map(({ key, name }) => ({
                  value: key,
                  label: name,
                }))}
                value={now.from || undefined}
                onPick={start}
                trigger={
                  <Button busy={busy}>
                    {from ? `A copy of ${from.name}` : "Choose a skill"}
                  </Button>
                }
              />
            </div>
          )}
          {now.how === "describe" && (
            <Ask
              path={`/apps/${appId}/skills/words`}
              body={(text) => ({
                text,
                ...(now.text.trim() && { skill: now.text }),
              })}
              label="What should agents do differently?"
              placeholder="Such as: emails to shops are short, name the amount, and never promise a day"
              send="Write it"
            >
              {(answer, close) => (
                <Suggested
                  before={now.text}
                  answer={answer}
                  onTake={() => {
                    change({ text: answer });
                    close();
                  }}
                  onLeave={close}
                />
              )}
            </Ask>
          )}
          <TextField
            label="Name"
            placeholder="Such as: Emails to shops"
            maxLength={80}
            value={now.name}
            onChange={(event) => change({ name: event.target.value })}
            {...(tried &&
              !now.name.trim() && { error: "Give the skill a name." })}
          />
          <Fields
            now={now}
            onChange={(part) => draft.change({ ...now, ...part })}
          />
          {refused && (
            <p className={styles.refused} role="alert">
              {refused}
            </p>
          )}
          <div className={styles.buttons}>
            <Button
              onClick={() => {
                if (!draft.found && now === empty) return back.onClick();
                ask({
                  title: "Throw this text away?",
                  text: "Nobody else has seen it.",
                  confirmLabel: "Throw away",
                  danger: true,
                  run: async () => {
                    draft.clear();
                    back.onClick();
                  },
                });
              }}
            >
              Cancel
            </Button>
            <Button
              variant="main"
              busy={busy}
              disabled={!!connection.wait}
              onClick={make}
            >
              Make a draft
            </Button>
            {connection.wait && (
              <span className={styles.note}>
                {connection.wait}. What you wrote is kept.
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/** When it is used, the text and the sample tasks. */
export function Fields({
  now,
  onChange,
}: {
  now: { when: string; text: string; samples: string };
  onChange: (
    part: Partial<{ when: string; text: string; samples: string }>,
  ) => void;
}) {
  return (
    <>
      <TextField
        label="Used for"
        placeholder="Such as: every email to a shop"
        maxLength={200}
        value={now.when}
        onChange={(event) => onChange({ when: event.target.value })}
      />
      <TextArea
        label="What it says"
        hint="Short points that somebody can follow and check. # makes a heading, - a point."
        rows={16}
        maxLength={20000}
        value={now.text}
        onChange={(event) => onChange({ text: event.target.value })}
      />
      <TextArea
        label="Sample tasks"
        hint="Up to five small tasks to try it with, one on each line."
        rows={3}
        value={now.samples}
        onChange={(event) => onChange({ samples: event.target.value })}
      />
    </>
  );
}

/** What an agent wrote. It counts only once the person takes it. */
export function Suggested({
  before,
  answer,
  onTake,
  onLeave,
}: {
  before: string;
  answer: string;
  onTake: () => void;
  onLeave: () => void;
}) {
  return (
    <div className={styles.section}>
      <h3 className={styles.name}>What the agent suggests</h3>
      <ComparedText {...toCompare(before, answer)} />
      <div className={styles.buttons}>
        <Button variant="main" onClick={onTake}>
          Take it
        </Button>
        <Button onClick={onLeave}>Leave it</Button>
      </div>
    </div>
  );
}
