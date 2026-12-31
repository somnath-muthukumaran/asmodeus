// Which repository calls which. Code reads it anew when a person asks, and what
// differs is only a proposal until they say yes.
import type { AppDetails, CallsChange, FoundCall } from "@asmodeus/contracts";
import {
  Button,
  Checkbox,
  SettingsGroup,
  SettingsRow,
  Spinner,
  Status,
} from "@asmodeus/ui";
import { useState } from "react";
import { useSession } from "../../../lib/session.ts";
import { useParts } from "../../../parts/context.ts";
import { useRun } from "../../home/useRun.ts";
import { useConnection } from "../../new-app/useConnection.ts";
import { byWhat } from "../../new-app/words.ts";
import styles from "../Settings.module.css";
import type { SendApp } from "./useApp.ts";
import { callOf, changeWords, mapChanges } from "./words.ts";

export function ServiceMap({
  one,
  all,
  may,
  send,
}: {
  one: AppDetails;
  all: AppDetails[];
  may: boolean;
  send: SendApp;
}) {
  const { done } = useParts();
  const { connection } = useSession();
  const { busy, refused, run } = useRun();
  const [id, setId] = useState("");
  const [off, setOff] = useState<Record<string, boolean>>({});
  const code = useConnection(id, setId);
  const wait = connection.wait;

  const nameOf = (key: string) => {
    for (const other of all) {
      const found = other.repositories.find((r) => r.id === key);
      if (!found) continue;
      return other.app.id === one.app.id
        ? found.name
        : `${found.name} (${other.app.name})`;
    }
    return "another repository";
  };
  const line = (call: FoundCall) =>
    `${nameOf(call.caller)} calls ${nameOf(call.called)}`;

  const found = code.connection;
  const looking = found?.state === "looking";
  const changes =
    found?.state === "found" ? mapChanges(one, found.calls ?? []) : undefined;
  const wanted = changes?.filter((change) => !off[change.id]) ?? [];
  const look = () => {
    setOff({});
    code.lookAgain(one.app.id, one.app.name);
  };
  const save = () =>
    run(async () => {
      await send("PUT", "/calls", {
        connectionId: id,
        add: wanted.flatMap((one) => (one.what === "gone" ? [] : [one.call])),
        removeIds: wanted.flatMap((one) =>
          one.agreementId ? [one.agreementId] : [],
        ),
      } satisfies CallsChange);
      code.forget();
      done("The map is up to date. New plans use it.");
    });

  return (
    <section className={styles.part}>
      <SettingsGroup heading="Who calls whom">
        {one.agreements.length === 0 && (
          <SettingsRow
            label="Nobody calls another one"
            text="As far as is known. Agents then treat each repository for itself."
          />
        )}
        {one.agreements.map((agreement) => {
          const call = callOf(agreement);
          return (
            <SettingsRow
              key={agreement.id}
              label={line(call)}
              text={byWhat(call)}
            />
          );
        })}
      </SettingsGroup>
      {may && !changes && (
        <div className={styles.buttons}>
          {looking ? (
            <>
              <p role="status" className={styles.text}>
                <Spinner /> Reading the code of {one.repositories.length}{" "}
                repositories. Nothing is sent to an AI.
              </p>
              <Button onClick={code.forget}>Cancel</Button>
            </>
          ) : (
            <Button
              busy={code.busy}
              disabled={!!wait}
              title={wait}
              onClick={look}
            >
              Look for changes
            </Button>
          )}
        </div>
      )}
      {(code.refused || found?.state === "failed") && (
        <p className={styles.refused} role="alert">
          {code.refused ?? found?.reason}
        </p>
      )}
      {changes?.length === 0 && (
        <div className={styles.buttons}>
          <p role="status" className={styles.text}>
            The code says the same as the map.
          </p>
          <Button onClick={code.forget}>Close</Button>
        </div>
      )}
      {changes && changes.length > 0 && (
        <>
          <h2 className={styles.heading}>The code says something else now</h2>
          <p className={styles.text}>Choose what the map takes over.</p>
          <ul className={styles.picks}>
            {changes.map((change) => (
              <li key={change.id}>
                <Checkbox
                  label={line(change.call)}
                  hint={byWhat(change.call)}
                  checked={!off[change.id]}
                  onCheckedChange={(yes) =>
                    setOff({ ...off, [change.id]: !yes })
                  }
                />
                <Status plain {...changeWords[change.what]} />
              </li>
            ))}
          </ul>
          {refused && (
            <p className={styles.refused} role="alert">
              {refused}
            </p>
          )}
          <div className={styles.buttons}>
            <Button onClick={code.forget}>Leave the map as it is</Button>
            <Button
              variant="main"
              busy={busy}
              disabled={!wanted.length || !!wait}
              title={wait}
              onClick={save}
            >
              Change the map
            </Button>
          </div>
        </>
      )}
      <p className={styles.small}>
        When one side changes, the other is checked too. Agents only read what
        belongs to another app.
      </p>
    </section>
  );
}
