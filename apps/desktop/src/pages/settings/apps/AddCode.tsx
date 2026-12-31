// Adds more code to an app. It is found in the same way as for a new app.
import type { AppDetails, MoreRepositories } from "@asmodeus/contracts";
import { Button, PageHead, Path } from "@asmodeus/ui";
import { useState } from "react";
import { useSession } from "../../../lib/session.ts";
import { useParts } from "../../../parts/context.ts";
import { Code, codeHint } from "../../new-app/Code.tsx";
import { useConnection } from "../../new-app/useConnection.ts";
import {
  callKey,
  callsBetween,
  chosen,
  empty,
  type Form,
} from "../../new-app/words.ts";
import styles from "../Settings.module.css";
import { useSendApp } from "./useApp.ts";

export function AddCode({
  one,
  all,
  reload,
  onBack,
}: {
  one: AppDetails;
  all: AppDetails[];
  reload: () => void;
  onBack: () => void;
}) {
  const { done } = useParts();
  const { connection } = useSession();
  const { send, run, busy, refused } = useSendApp(one.app.id, reload);
  const [form, setForm] = useState<Form>(empty);
  const change = (part: Partial<Form>) =>
    setForm((now) => ({ ...now, ...part }));
  const code = useConnection(form.connection, (connection) =>
    change({ connection }),
  );
  const { name } = one.app;
  const offline = connection.wait !== undefined;
  const found = code.connection;
  const belong = chosen(found?.repositories ?? [], form.off);
  const hint = codeHint({ form, code });
  const add = () =>
    run(async () => {
      await send("POST", "/repositories", {
        connectionId: form.connection,
        repositories: belong.map((repository) => ({
          key: repository.key,
          run: form.runs[repository.key] ?? repository.run,
        })),
        calls: callsBetween(found, form.off).filter(
          (call) => !form.offCalls[callKey(call)],
        ),
      } satisfies MoreRepositories);
      done(
        `Added ${belong.map((repository) => repository.name).join(", ")} to ${name}.`,
      );
      onBack();
    });
  return (
    <div className={styles.page}>
      <div className={styles.path}>
        <Path
          steps={[
            { label: name, onClick: onBack },
            { label: "Add a repository" },
          ]}
        />
      </div>
      <PageHead
        title={`Add a repository to ${name}`}
        text="Asmodeus reads it once and finds its language, tests and start command. A repository belongs to one app."
      />
      <div className={styles.scroll}>
        <div className={styles.detail}>
          <Code
            form={form}
            change={change}
            code={code}
            offline={offline}
            more
            apps={all.map(({ app }) => app)}
          />
          {refused && (
            <p className={styles.refused} role="alert">
              {refused}
            </p>
          )}
          <div className={styles.buttons}>
            <Button onClick={onBack}>Cancel</Button>
            <Button
              variant="main"
              busy={busy}
              disabled={!!hint || offline}
              onClick={add}
            >
              Add it
            </Button>
          </div>
          {hint && (
            <p className={styles.small} role="status">
              {hint}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
