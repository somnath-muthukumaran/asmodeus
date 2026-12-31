import type { StrategyRow } from "@asmodeus/contracts";
import {
  Button,
  lettersOf,
  Mark,
  SettingsGroup,
  SettingsRow,
} from "@asmodeus/ui";
import { useState } from "react";
import { whoCan } from "../../../app/words.ts";
import { useSession } from "../../../lib/session.ts";
import { useParts } from "../../../parts/context.ts";
import { FormDialog } from "../../../parts/FormDialog.tsx";
import { useRun } from "../../home/useRun.ts";
import styles from "./Strategies.module.css";
import { useSend } from "./useSend.ts";
import { difference } from "./words.ts";

type App = { id: string; name: string };

/** The apps that follow a strategy, and the way for another one to follow it. */
export function Apps({
  row,
  rows,
  edits,
  dirty,
}: {
  row: StrategyRow;
  rows: StrategyRow[];
  edits: boolean;
  dirty: boolean;
}) {
  const { me } = useParts();
  const { connection } = useSession();
  const [moving, setMoving] = useState<{ app: App; from: StrategyRow }>();
  const { name } = row.strategy;
  const here = row.apps ?? [];
  const others = rows
    .filter((other) => other.key !== row.key)
    .flatMap((from) => (from.apps ?? []).map((app) => ({ app, from })));
  return (
    <div className={styles.part}>
      <SettingsGroup heading={`Apps that follow ${name}`}>
        {here.length === 0 && <SettingsRow label="No app follows it yet." />}
        {here.map((app) => (
          <SettingsRow
            key={app.id}
            label={app.name}
            mark={<Mark text={lettersOf(app.name)} />}
            text={`Follows ${name}`}
          />
        ))}
      </SettingsGroup>
      {edits && others.length > 0 && (
        <SettingsGroup heading="Move an app here">
          {others.map(({ app, from }) => (
            <SettingsRow
              key={app.id}
              label={app.name}
              mark={<Mark text={lettersOf(app.name)} />}
              text={`Follows ${from.strategy.name}`}
            >
              <Button
                aria-label={`Move ${app.name} here`}
                disabled={dirty || !!connection.wait}
                title={
                  dirty ? "Save or discard your changes first" : connection.wait
                }
                onClick={() => setMoving({ app, from })}
              >
                Move here
              </Button>
            </SettingsRow>
          ))}
        </SettingsGroup>
      )}
      <section className={styles.part}>
        <h2 className={styles.heading}>How moving works</h2>
        <p className={styles.text}>
          An app follows one strategy.{" "}
          {me.alone
            ? "Moving it asks first."
            : `${whoCan(me.access, "settings", "edit")} can move it, and the move asks first.`}{" "}
          The checks that stop and the ones that start are listed before you
          confirm.
        </p>
        <p className={styles.text}>
          Work already running keeps the strategy it started with.
        </p>
        <p className={styles.text}>
          For a quick experiment next to a production app, use an app of its own
          that follows Spike or Prototype.
        </p>
      </section>
      {moving && (
        <Move {...moving} to={row} onClose={() => setMoving(undefined)} />
      )}
    </div>
  );
}

function Move({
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
