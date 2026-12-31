// What an agent is told: read, edited by section or as Markdown, changed by an
// agent, tried, and saved with what changed and why.
import {
  type AgentVersion,
  type AiTeam,
  type AiTeamChange,
  may,
  type PersonShort,
  type TeamAgent,
} from "@asmodeus/contracts";
import {
  Button,
  ComparedText,
  Flag,
  SettingsGroup,
  Switch,
  TextArea,
  TextField,
  Written,
} from "@asmodeus/ui";
import { useState } from "react";
import { useDraft } from "../../../lib/drafts.ts";
import { useLoaded, useSession } from "../../../lib/session.ts";
import { useParts } from "../../../parts/context.ts";
import { nameOf } from "../../../parts/decision/state.ts";
import styles from "../agents/AiTeam.module.css";
import { day } from "../agents/words.ts";
import { Ask } from "./Ask.tsx";
import { sections, toCompare, toSections, toText } from "./sections.ts";

type Edited = { from: string; text: string; when: string };

export function Instructions({
  appId,
  agent,
  busy,
  run,
  put,
}: {
  appId: string;
  agent: TeamAgent;
  busy: boolean;
  run: (work: () => Promise<void>) => void;
  put: (change: AiTeamChange) => Promise<AiTeam>;
}) {
  const { me, ask, done } = useParts();
  const { connection } = useSession();
  const saved = agent.instructions ?? "";
  const isDraft = agent.state === "draft";
  const mine = isDraft && agent.byId === me.person.id;
  const mayEdit = isDraft ? mine : may(me, "instr", "edit");
  const draft = useDraft<Edited | null>(
    me.person.id,
    `instructions/${appId}/${agent.key}`,
    null,
  );
  const [step, setStep] = useState<"read" | "compare" | "review">("read");
  const [markdown, setMarkdown] = useState(false);
  const [tries, setTries] = useState(false);
  const [note, setNote] = useState("");
  const now = mayEdit ? draft.value : null;
  const when = agent.when ?? "";
  const changed =
    !!now &&
    (now.text.trim() !== saved.trim() || now.when.trim() !== when.trim());

  const save = (text: string, more: { when?: string; note?: string }) =>
    put({
      agents: [
        {
          key: agent.key,
          revision: agent.revision,
          setup: agent.setup,
          instructions: text,
          ...(more.note && { note: more.note }),
          ...(more.when !== undefined && { when: more.when }),
        },
      ],
    });
  const leave = () => {
    draft.clear();
    setStep("read");
    setNote("");
    setTries(false);
  };

  if (!now) {
    const parts = toSections(saved);
    const only = Object.keys(parts).length === 1 && parts.Role;
    return (
      <div className={styles.part}>
        <div className={styles.buttons}>
          {mayEdit && (
            <Button
              variant="main"
              onClick={() => draft.change({ from: saved, text: saved, when })}
            >
              Edit instructions
            </Button>
          )}
          {agent.usualInstructions && (
            <Button
              aria-pressed={step === "compare"}
              onClick={() => setStep(step === "compare" ? "read" : "compare")}
            >
              {step === "compare"
                ? "Show the text"
                : "Compare with the built-in ones"}
            </Button>
          )}
          {agent.usualInstructions && mayEdit && (
            <Button
              disabled={busy || !!connection.wait}
              onClick={() =>
                ask({
                  title: `Go back to the built-in instructions of ${agent.copyOf ? "the agent it is a copy of" : agent.name}?`,
                  text: "What your team wrote stays in the history. New tasks use the built-in ones.",
                  confirmLabel: "Go back",
                  run: async () => {
                    await save("", { note: "Back to the built-in ones" });
                    setStep("read");
                    done("The built-in instructions are used again.");
                  },
                })
              }
            >
              Go back to them
            </Button>
          )}
        </div>
        <Changed agent={agent} />
        {agent.copyOf && (
          <SettingsGroup heading="When to use it">
            <div className={styles.section}>
              <div>
                <Flag tone="info" word="Used for routing" />
              </div>
              <p className={styles.text}>{when}</p>
            </div>
          </SettingsGroup>
        )}
        {step === "compare" && agent.usualInstructions ? (
          <ComparedText {...toCompare(agent.usualInstructions, saved)} />
        ) : only ? (
          <Written text={only} />
        ) : (
          sections
            .filter(({ key }) => parts[key])
            .map(({ key }) => (
              <SettingsGroup key={key} heading={key}>
                <div className={styles.section}>
                  <Written text={parts[key] ?? ""} />
                </div>
              </SettingsGroup>
            ))
        )}
      </div>
    );
  }

  const text = now.text;
  const write = (next: string) => draft.change({ ...now, text: next });
  const words = `/apps/${appId}/ai-team/words`;
  const about = (asked: string, tries: boolean) => ({
    key: agent.key,
    instructions: text,
    text: asked,
    tries,
  });
  const parts = toSections(text);
  const moved = now.from !== saved && (
    <p className={styles.refused} role="status">
      Somebody else saved these instructions in the meantime. Your text is kept.
      What you save takes the place of theirs, so compare first.
    </p>
  );

  if (step === "review") {
    return (
      <div className={styles.part}>
        <h3 className={styles.name}>What changes</h3>
        {moved}
        {now.when.trim() !== when.trim() && (
          <SettingsGroup heading="When to use it">
            <div className={styles.section}>
              <ComparedText
                before={[{ id: "when", text: when }]}
                after={[{ id: "when", text: now.when }]}
              />
            </div>
          </SettingsGroup>
        )}
        <ComparedText {...toCompare(saved, text)} onlyChanges />
        {!isDraft && (
          <TextField
            label="What changed and why"
            hint="It stands in the history, for the others and for you later."
            placeholder="For example: never touch a migration without asking"
            maxLength={300}
            value={note}
            onChange={(event) => setNote(event.target.value)}
          />
        )}
        <div className={styles.buttons}>
          <Button onClick={() => setStep("read")}>Back to editing</Button>
          <Button
            variant="main"
            busy={busy}
            disabled={!!connection.wait || (!isDraft && !note.trim())}
            onClick={() =>
              run(async () => {
                await save(text.trim(), {
                  note: note.trim(),
                  ...(agent.copyOf && { when: now.when.trim() }),
                });
                leave();
                done(
                  isDraft
                    ? "The draft is saved."
                    : "Saved. New tasks use it. Tasks that run keep what they have.",
                );
              })
            }
          >
            {isDraft ? "Save the draft" : "Save"}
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

  return (
    <div className={styles.part}>
      <div className={styles.head}>
        <div className={styles.buttons}>
          <Switch
            label="Markdown"
            checked={markdown}
            onCheckedChange={setMarkdown}
          />
          <Button aria-pressed={tries} onClick={() => setTries(!tries)}>
            Try it
          </Button>
        </div>
        <div className={styles.buttons}>
          <Button
            onClick={() =>
              changed
                ? ask({
                    title: "Throw your changes away?",
                    text: "The instructions stay as they were.",
                    confirmLabel: "Throw away",
                    danger: true,
                    run: async () => leave(),
                  })
                : leave()
            }
          >
            Cancel
          </Button>
          <Button
            variant="main"
            disabled={
              !changed || !text.trim() || (!!agent.copyOf && !now.when.trim())
            }
            onClick={() => setStep("review")}
          >
            Review and save
          </Button>
        </div>
      </div>
      {draft.found && (
        <p className={styles.note}>
          Your text from the last time is still here.
        </p>
      )}
      {!draft.kept && (
        <p className={styles.refused} role="alert">
          This computer does not keep your text. Save it before you leave.
        </p>
      )}
      {moved}
      <Ask
        path={words}
        body={(asked) => about(asked, false)}
        ready={!!text.trim()}
        label="Let an agent change it"
        placeholder="Such as: never touch migrations without asking"
        send="Suggest a change"
      >
        {(answer, close) => (
          <SettingsGroup heading="What the agent suggests">
            <div className={styles.section}>
              <ComparedText {...toCompare(text, answer)} onlyChanges />
              <div className={styles.buttons}>
                <Button
                  variant="main"
                  onClick={() => {
                    write(answer);
                    close();
                    done("It is in your text. Nothing is saved yet.", () =>
                      write(text),
                    );
                  }}
                >
                  Take it
                </Button>
                <Button onClick={close}>Leave it</Button>
              </div>
            </div>
          </SettingsGroup>
        )}
      </Ask>
      {tries && (
        <Ask
          path={words}
          body={(asked) => about(asked, true)}
          ready={!!text.trim()}
          label="Try it with a request"
          placeholder="A sample request, such as: add a refund endpoint"
          send="Say what it would do"
        >
          {(answer) => (
            <SettingsGroup heading="What it would do">
              <div className={styles.section}>
                <Written text={answer} />
                <p className={styles.note}>
                  With the text as you have it now. Nothing ran, and nothing
                  changed.
                </p>
              </div>
            </SettingsGroup>
          )}
        </Ask>
      )}
      {agent.copyOf && (
        <TextArea
          label="When to use it"
          hint="Asmodeus reads this to choose which work goes to it."
          maxLength={500}
          value={now.when}
          onChange={(event) =>
            draft.change({ ...now, when: event.target.value })
          }
        />
      )}
      {markdown ? (
        <TextArea
          label="Instructions as Markdown"
          rows={22}
          maxLength={20000}
          value={text}
          onChange={(event) => write(event.target.value)}
        />
      ) : (
        sections.map(({ key, hint }) => (
          <Section
            key={key}
            name={key}
            hint={hint}
            words={parts[key] ?? ""}
            onChange={(words) =>
              write(toText({ ...toSections(text), [key]: words }))
            }
          />
        ))
      )}
    </div>
  );
}

/** Keeps the spaces and empty lines of the person while they write. */
function Section({
  name,
  hint,
  words,
  onChange,
}: {
  name: string;
  hint: string;
  words: string;
  onChange: (words: string) => void;
}) {
  const [typed, setTyped] = useState(words);
  const shown = typed.trim() === words ? typed : words;
  return (
    <TextArea
      label={name}
      hint={hint}
      rows={Math.min(14, Math.max(2, shown.split("\n").length + 1))}
      value={shown}
      onChange={(event) => {
        setTyped(event.target.value);
        onChange(event.target.value);
      }}
    />
  );
}

/** Who changed the instructions last, and why. */
function Changed({ agent }: { agent: TeamAgent }) {
  const { me } = useParts();
  const people = useLoaded<PersonShort[]>("/people", ["person"]).data ?? [];
  const versions = agent.versions ?? [];
  const at = versions.findLastIndex(
    (one: AgentVersion, i) =>
      one.instructions !== (versions[i - 1]?.instructions ?? undefined),
  );
  const last = versions[at];
  if (agent.state === "draft") return null;
  return (
    <p className={styles.note}>
      {last
        ? `Version ${last.number}, changed by ${last.byId === me.person.id ? "you" : nameOf(last.byId, people, me.person.id)}, ${day(last.at)}${last.note ? `: ${last.note}` : ""}`
        : agent.usualInstructions
          ? "Written by your team"
          : "As they are built in"}
    </p>
  );
}
