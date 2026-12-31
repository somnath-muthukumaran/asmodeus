// Which model does the work of each size, and who gets the code for that.
import { type AiTeam, type ModelSize, may } from "@asmodeus/contracts";
import {
  Button,
  LinkButton,
  PickMenu,
  SettingsGroup,
  SettingsRow,
} from "@asmodeus/ui";
import { useParts } from "../../../parts/context.ts";
import { useTechnical } from "../../../parts/technical.tsx";
import { modelName, providerName } from "../../running/rows.ts";
import styles from "./AiTeam.module.css";
import {
  choiceOf,
  codeGoesTo,
  type Draft,
  keyOf,
  modelFor,
  sizes,
  whoUses,
  withModel,
  wordOf,
} from "./words.ts";

const byItself = "by-itself";

export function Models({
  team,
  draft,
  onChange,
}: {
  team: AiTeam;
  draft: Draft;
  onChange: (draft: Draft) => void;
}) {
  const { me, go } = useParts();
  const [technical] = useTechnical();
  const tools = team.tools ?? [];
  const saved = team.models ?? {};
  const edits = may(me, "models", "edit");
  const options = tools.flatMap(({ provider, models }) =>
    models.map((model) => ({
      value: keyOf({ provider, model }),
      label: wordOf({ provider, model }, technical),
    })),
  );

  const lines = (size: ModelSize) => {
    const model = modelFor(team, draft, size);
    const chosen = (draft.models?.after ?? saved)[size];
    if (!model) {
      return tools.length
        ? "The app takes the model of this size from the first tool that is ready"
        : "Not known, because no coding tool is ready on this computer";
    }
    const known = team.work?.find((one) => keyOf(one) === keyOf(model));
    return [
      wordOf(model, technical),
      codeGoesTo(model.provider),
      ...(known && !known.priceKnown ? ["Price not known"] : []),
      ...(chosen && keyOf(chosen) !== keyOf(model)
        ? [
            `${modelName(chosen.model, technical)} was chosen, but ${providerName(chosen.provider)} cannot take the work now`,
          ]
        : chosen
          ? []
          : ["Chosen by the app"]),
    ].join(". ");
  };

  return (
    <div className={styles.content}>
      <div className={styles.intro}>
        <h2 className={styles.name}>Models</h2>
        <p className={styles.text}>
          The size of a job decides which model works on it. Choose one model
          for each size. They can come from different tools.
        </p>
      </div>
      <SettingsGroup>
        {sizes.map(({ key, name, for: use }) => {
          const chosen = (draft.models?.after ?? saved)[key];
          return (
            <SettingsRow
              key={key}
              label={name}
              text={`${use}. Used by ${whoUses(team, draft, key)}.`}
              below={<p className={styles.note}>{lines(key)}.</p>}
            >
              {edits && options.length > 0 && (
                <PickMenu
                  title={`Which model does the ${name.toLowerCase()} jobs?`}
                  options={[
                    ...(chosen
                      ? [{ value: byItself, label: "Let the app choose" }]
                      : []),
                    ...options,
                  ]}
                  value={chosen && keyOf(chosen)}
                  onPick={(value) =>
                    onChange(
                      withModel(
                        draft,
                        saved,
                        key,
                        value === byItself ? undefined : choiceOf(value),
                      ),
                    )
                  }
                  trigger={
                    <Button aria-label={`Change the model for ${name}`}>
                      Change
                    </Button>
                  }
                />
              )}
            </SettingsRow>
          );
        })}
      </SettingsGroup>
      {tools.length < 2 && (
        <p className={styles.note}>
          {tools[0]
            ? `Only ${providerName(tools[0].provider)} is ready on this computer, so all three come from it.`
            : "No coding tool is ready on this computer, so there is nothing to choose from."}{" "}
          <LinkButton onClick={() => go("/setup")}>
            Connect a coding tool
          </LinkButton>
        </p>
      )}
      <SettingsGroup heading="When a tool reaches its limit">
        <SettingsRow
          label={
            team.asksWhenUsedUp
              ? "The work waits, and a person is asked"
              : "The next tool goes on, with a model of the same size or stronger"
          }
          text="This is the same for all apps. A weaker model is never used without a yes."
        >
          {may(me, "settings", "view") && (
            <LinkButton onClick={() => go("/settings/providers")}>
              Open Providers
            </LinkButton>
          )}
        </SettingsRow>
      </SettingsGroup>
      <p className={styles.note}>
        A Reviewer is one size above the writer. Small work moves up one size
        after a failed try.
      </p>
    </div>
  );
}
