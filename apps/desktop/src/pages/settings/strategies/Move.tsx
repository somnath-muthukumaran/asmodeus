// Asks before an app follows another strategy, and says what changes with it.
import type { StrategyRow } from "@asmodeus/contracts";
import { Button } from "@asmodeus/ui";
import { useParts } from "../../../parts/context.ts";
import { FormDialog } from "../../../parts/FormDialog.tsx";
import { useRun } from "../../home/useRun.ts";
import styles from "../Settings.module.css";
import { useSend } from "./useSend.ts";
import { difference } from "./words.ts";

type App = { id: string; name: string };

export function Move({
  app,
  from,
  to,
  onClose,
}: {
  app: App;
  from: StrategyRow;
  to: StrategyRow;
  onClose: () => void;
}) {
  const { done } = useParts();
  const send = useSend();
  const { busy, refused, run } = useRun();
  const [was, will] = [from.strategy.name, to.strategy.name];
  const { stops, starts } = difference(from.strategy, to.strategy);
  const move = (key: string) =>
    send("PUT", `/apps/${app.id}/strategy`, { strategy: key });
  const list = (heading: string, texts: string[]) =>
    texts.length > 0 && (
      <section>
        <h3 className={styles.heading}>{heading}</h3>
        <ul className={styles.always}>
          {texts.map((text) => (
            <li key={text}>{text}</li>
          ))}
        </ul>
      </section>
    );
  return (
    <FormDialog
      title={`Move ${app.name} from ${was} to ${will}?`}
      description={`New work in ${app.name} follows ${will} at once. Work already running keeps ${was}. An idea that is not split into tickets yet gets its tickets the new way.`}
      onClose={onClose}
    >
      {(close) => (
        <div className={styles.form}>
          {list(`These checks stop for ${app.name}`, stops)}
          {list(`These checks start for ${app.name}`, starts)}
          {!stops.length && !starts.length && (
            <p className={styles.text}>The same checks run in both.</p>
          )}
          {refused && (
            <p className={styles.refused} role="alert">
              {refused}
            </p>
          )}
          <div className={styles.buttons}>
            <Button onClick={close}>Cancel</Button>
            <Button
              variant="main"
              busy={busy}
              onClick={() =>
                run(async () => {
                  await move(to.key);
                  onClose();
                  done(
                    `${app.name} now follows ${will}. Work already running keeps ${was}.`,
                    async () => {
                      await move(from.key);
                    },
                  );
                })
              }
            >
              Move {app.name}
            </Button>
          </div>
        </div>
      )}
    </FormDialog>
  );
}
