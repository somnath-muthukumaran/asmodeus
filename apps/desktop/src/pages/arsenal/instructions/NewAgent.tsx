// An agent of one's own: a copy of one of the six, first as a private draft.
import {
  type AgentKey,
  agentDefaults,
  type TeamAgent,
} from "@asmodeus/contracts";
import { Button, Choice, TextArea, TextField } from "@asmodeus/ui";
import { useState } from "react";
import { useDraft } from "../../../lib/drafts.ts";
import { useSession } from "../../../lib/session.ts";
import { useParts } from "../../../parts/context.ts";
import { useRun } from "../../home/useRun.ts";
import styles from "../agents/AiTeam.module.css";

const empty = { copyOf: "builder", name: "", when: "" };

export function NewAgent({
  appId,
  onMade,
  onCancel,
}: {
  appId: string;
  onMade: (key: string) => void;
  onCancel: () => void;
}) {
  const { me, done } = useParts();
  const { api, connection } = useSession();
  const { busy, refused, run } = useRun();
  const draft = useDraft(me.person.id, `new-agent/${appId}`, empty);
  const [tried, setTried] = useState(false);
  const { copyOf, name, when } = draft.value;
  const change = (part: Partial<typeof empty>) =>
    draft.change({ ...draft.value, ...part });
  const make = () => {
    setTried(true);
    if (!name.trim() || !when.trim()) return;
    run(async () => {
      const made = await api.request<TeamAgent>(`/apps/${appId}/agents`, {
        method: "POST",
        body: {
          copyOf: copyOf as AgentKey,
          name: name.trim(),
          when: when.trim(),
        },
      });
      draft.clear();
      done(
        me.alone
          ? "It is a draft. No work goes to it before you add it."
          : "It is a draft that only you see. No work goes to it before it is added.",
      );
      onMade(made.key);
    });
  };
  return (
    <form
      className={styles.content}
      onSubmit={(event) => {
        event.preventDefault();
        make();
      }}
    >
      <div className={styles.intro}>
        <h2 className={styles.name}>New agent</h2>
        <p className={styles.text}>
          It begins as a copy of one of the six, with its skills, tools and
          instructions. You change them next, and try it before it gets work.
        </p>
      </div>
      <Choice
        label="A copy of"
        value={copyOf}
        onValueChange={(next) => change({ copyOf: next })}
        options={agentDefaults.agents.map((one) => ({
          value: one.key,
          label: one.name,
          lines: [one.does],
        }))}
      />
      <TextField
        label="Name"
        placeholder="Such as: Data builder"
        maxLength={60}
        value={name}
        onChange={(event) => change({ name: event.target.value })}
        {...(tried && !name.trim() && { error: "Give the agent a name." })}
      />
      <TextArea
        label="When to use it"
        hint="Asmodeus reads this to choose which work goes to it."
        placeholder="The kind of work Asmodeus should send to it"
        maxLength={500}
        value={when}
        onChange={(event) => change({ when: event.target.value })}
        {...(tried &&
          !when.trim() && { error: "Say when Asmodeus should use it." })}
      />
      {refused && (
        <p className={styles.refused} role="alert">
          {refused}
        </p>
      )}
      <div className={styles.buttons}>
        <Button onClick={onCancel}>Cancel</Button>
        <Button
          variant="main"
          type="submit"
          busy={busy}
          disabled={!!connection.wait}
        >
          Make a draft
        </Button>
        {connection.wait && (
          <span className={styles.note}>
            {connection.wait}. What you wrote is kept.
          </span>
        )}
      </div>
    </form>
  );
}
