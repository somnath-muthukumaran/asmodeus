import type {
  ProviderList,
  ProviderRow,
  UsagePanel,
} from "@asmodeus/contracts";
import {
  Beside,
  BesideBlock,
  BesideRow,
  Button,
  Figures,
  Flag,
  PaceBar,
  Status,
} from "@asmodeus/ui";
import { bar } from "../../../app/Usage.tsx";
import { useLoaded } from "../../../lib/session.ts";
import { useParts } from "../../../parts/context.ts";
import { useTechnical } from "../../../parts/technical.tsx";
import { providerName } from "../../running/rows.ts";
import styles from "../Settings.module.css";
import {
  about,
  agentsOf,
  allowedModels,
  connectionOf,
  connections,
  makerOf,
  modelNames,
  whenUsedUp,
} from "./words.ts";

/** More models than this are too many to read here. */
const most = 6;

export function Preview({
  row,
  list,
  onOpen,
}: {
  row: ProviderRow;
  list: ProviderList;
  onOpen: () => void;
}) {
  const { me } = useParts();
  const [technical] = useTechnical();
  const usage = useLoaded<UsagePanel>("/usage", ["job", "person", "cost_line"]);
  const tool = usage.data?.tools?.find((one) => one.provider === row.key);
  const name = providerName(row.key);
  const mine = connectionOf(
    list.people.find((one) => one.id === me.person.id),
    row.key,
  );
  const count = (...states: string[]) =>
    list.people.filter((one) => states.includes(connectionOf(one, row.key)))
      .length;
  const allowed = allowedModels(row);
  const names = modelNames(
    allowed.map((one) => one.model),
    technical,
  );
  const first = [...names.values()].slice(0, most).join(", ");
  const rest = allowed.length - most;
  return (
    <Beside label={`Preview of ${name}`}>
      <div className={styles.intro}>
        <h2 className={styles.name}>{name}</h2>
        <span className={styles.flags}>
          <Flag tone="neutral" word={makerOf(row.key)} />
          {row.off && <Flag tone="warn" word="Off for the organisation" />}
        </span>
        <p className={styles.text}>{about(row.key)}</p>
      </div>
      <Button onClick={onOpen}>Open {name}</Button>
      <section className={styles.part}>
        <h2 className={styles.heading}>Your connection</h2>
        <span className={styles.flags}>
          <Status plain {...connections[mine]} />
        </span>
        {mine === "connected" &&
          tool?.windows.map((window) => (
            <PaceBar
              key={window.name}
              {...bar(window, usage.data?.warnAt ?? 1)}
            />
          ))}
      </section>
      {!me.alone && (
        <section className={styles.part}>
          <h2 className={styles.heading}>The team</h2>
          <Figures
            label={`People and ${name}`}
            figures={[
              {
                value: String(count("connected")),
                text: "connected",
                tone: "good",
              },
              { value: String(count("expired")), text: "sign-in expired" },
              {
                value: String(
                  count("not_connected", "not_installed", "not_ready"),
                ),
                text: "not connected",
              },
            ]}
          />
        </section>
      )}
      <BesideBlock heading="How it is used">
        <BesideRow
          title="Models allowed"
          note={
            row.models.length === 0
              ? "Known when somebody is connected"
              : allowed.length === 0
                ? "None"
                : rest > 0
                  ? `${first} and ${rest} more`
                  : first
          }
        />
        <BesideRow
          title="Agents"
          note={agentsOf(row.moves).join(", ") || "None on your computer"}
        />
        {!row.off && (
          <BesideRow title="If it runs out" note={whenUsedUp(list, row.key)} />
        )}
      </BesideBlock>
    </Beside>
  );
}
