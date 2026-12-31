import {
  agentDefaults,
  type ProviderModelRow,
  type ProviderRow,
  type ProviderRules,
} from "@asmodeus/contracts";
import { SearchField, Switch, Table } from "@asmodeus/ui";
import { useState } from "react";
import { useParts } from "../../../parts/context.ts";
import { useTechnical } from "../../../parts/technical.tsx";
import { providerName } from "../../running/rows.ts";
import styles from "../Settings.module.css";
import type { Change, Run } from "./useProviders.ts";
import {
  agentsOf,
  allowedModels,
  modelNames,
  movesOf,
  withModel,
} from "./words.ts";

/** Some tools have hundreds. So many stand here at once. */
const most = 40;

const sizeName = (key: string) =>
  agentDefaults.sizes.find((size) => size.key === key)?.name ?? key;

export function Models({
  row,
  rules,
  fixed,
  run,
  change,
}: {
  row: ProviderRow;
  rules: ProviderRules;
  fixed: boolean;
  run: Run;
  change: Change;
}) {
  const { ask, done } = useParts();
  const [technical] = useTechnical();
  const [search, setSearch] = useState("");
  const tool = providerName(row.key);
  const names = modelNames(
    row.models.map((one) => one.model),
    technical,
  );
  const nameOf = (one: ProviderModelRow) => names.get(one.model) ?? one.model;

  const allow = (one: ProviderModelRow, yes: boolean) => {
    const name = nameOf(one);
    const next = withModel(rules, row.key, one.model, yes);
    if (yes) {
      run(() => change(next, `${name} is allowed again.`));
      return;
    }
    if (allowedModels(row).length === 1) {
      done(`${name} is the last model allowed here. Turn ${tool} off instead.`);
      return;
    }
    const moves = movesOf(one.moves, technical);
    ask({
      title: `Turn off ${name}?`,
      text: moves.length
        ? `Running tasks finish. On your computer these agents move for new tasks: ${moves.join("; ")}.`
        : "No agent on your computer uses it now. It stops being offered for new work.",
      confirmLabel: `Turn off ${name}`,
      run: () => change(next, `${name} is off. Running tasks finish.`),
    });
  };

  if (row.models.length === 0) {
    return (
      <p className={styles.text}>
        The models are known when somebody is connected to {tool}.
      </p>
    );
  }
  const wanted = search.trim().toLowerCase();
  const found = row.models.filter((one) =>
    `${nameOf(one)} ${one.model}`.toLowerCase().includes(wanted),
  );
  return (
    <div className={styles.part}>
      <p className={styles.text}>
        The models that {tool} names. The size of a job decides which one works
        on it.
      </p>
      {row.models.length > 10 && (
        <SearchField
          label="Search models"
          value={search}
          onValueChange={setSearch}
        />
      )}
      {found.length === 0 ? (
        <p className={styles.text}>No model has this name.</p>
      ) : (
        <Table
          caption="Models"
          hideCaption
          columns={[
            { header: "Allowed" },
            { header: "Model" },
            { header: "Does the work of size" },
            { header: "Agents using it" },
          ]}
          rows={found.slice(0, most).map((one) => ({
            id: one.model,
            cells: [
              <Switch
                key="on"
                label={nameOf(one)}
                hideLabel
                checked={!one.off}
                disabled={fixed}
                onCheckedChange={(yes) => allow(one, yes)}
              />,
              nameOf(one),
              one.sizes.map(sizeName).join(", ") || "–",
              agentsOf(one.moves).join(", ") || "None right now",
            ],
          }))}
        />
      )}
      {found.length > most && (
        <p className={styles.small}>
          {most} of {found.length} are shown. Search for the others.
        </p>
      )}
    </div>
  );
}
