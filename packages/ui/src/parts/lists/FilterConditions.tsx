import { useEffect, useRef } from "react";
import { Button } from "../../button/Button.tsx";
import { IconButton } from "../../button/IconButton.tsx";
import { Chip } from "../../chip/Chip.tsx";
import { TextField } from "../../field/TextField.tsx";
import { Icon } from "../../icon/Icon.tsx";
import styles from "./FilterConditions.module.css";

type Choice = { id: string; label: string };

export type FilterConditionsField = Choice & {
  operators: Choice[];
  /** Leave out for a value that is typed. */
  values?: Choice[];
};

export type FilterConditionsCondition = {
  field: string;
  operator: string;
  value: string;
};

export type FilterConditionsProps = {
  /** Read out as the name of the group. */
  label: string;
  fields: FilterConditionsField[];
  conditions: FilterConditionsCondition[];
  onChange: (conditions: FilterConditionsCondition[]) => void;
  /** View only: the conditions are shown, not changed. */
  readOnly?: boolean;
  /** Shown when there is no condition. */
  empty?: string;
  addLabel?: string;
  clearLabel?: string;
  removeLabel?: string;
  /** Names of the three controls of a condition. */
  fieldLabel?: string;
  operatorLabel?: string;
  valueLabel?: string;
};

const start = (field: FilterConditionsField): FilterConditionsCondition => ({
  field: field.id,
  operator: field.operators[0]?.id ?? "",
  value: field.values?.[0]?.id ?? "",
});

const nameOf = (choices: Choice[] | undefined, id: string) =>
  choices?.find((choice) => choice.id === id)?.label ?? id;

function Select({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: Choice[];
  onChange: (value: string) => void;
}) {
  return (
    <span className={styles.box}>
      <select
        className={styles.select}
        aria-label={label}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      >
        {options.map((option) => (
          <option key={option.id} value={option.id}>
            {option.label}
          </option>
        ))}
      </select>
      <Icon name="chevron" />
    </span>
  );
}

export function FilterConditions({
  label,
  fields,
  conditions,
  onChange,
  readOnly,
  empty = "No filter",
  addLabel = "Add filter",
  clearLabel = "Clear all",
  removeLabel = "Remove filter",
  fieldLabel = "Field",
  operatorLabel = "Condition",
  valueLabel = "Value",
}: FilterConditionsProps) {
  const root = useRef<HTMLDivElement>(null);
  /** Where the focus goes once the caller has passed the change back. */
  const next = useRef<string>(undefined);
  useEffect(() => {
    if (!next.current) return;
    root.current?.querySelector<HTMLElement>(next.current)?.focus();
    next.current = undefined;
  });

  const change = (at: number, condition: FilterConditionsCondition) =>
    onChange(conditions.map((old, i) => (i === at ? condition : old)));
  const add = () => {
    const first = fields[0];
    if (!first) return;
    next.current = `[data-at="${conditions.length}"] select`;
    onChange([...conditions, start(first)]);
  };
  const remove = (at: number) => {
    const left = conditions.length - 1;
    next.current = left
      ? `[data-at="${Math.min(at, left - 1)}"] [data-remove]`
      : "[data-add]";
    onChange(conditions.filter((_, i) => i !== at));
  };

  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset would need a visible legend
    <div ref={root} role="group" aria-label={label} className={styles.filters}>
      {!conditions.length && <p className={styles.empty}>{empty}</p>}
      {readOnly ? (
        <div className={styles.chips}>
          {conditions.map((condition, at) => {
            const field = fields.find((f) => f.id === condition.field);
            return (
              <Chip key={at}>
                {[
                  field?.label ?? condition.field,
                  nameOf(field?.operators, condition.operator),
                  nameOf(field?.values, condition.value),
                ].join(" ")}
              </Chip>
            );
          })}
        </div>
      ) : (
        <>
          {conditions.map((condition, at) => {
            const field = fields.find((f) => f.id === condition.field);
            const nth = ` ${at + 1}`;
            return (
              <div key={at} className={styles.row} data-at={at}>
                <Select
                  label={fieldLabel + nth}
                  value={condition.field}
                  options={fields}
                  onChange={(id) => {
                    const chosen = fields.find((f) => f.id === id);
                    if (chosen) change(at, start(chosen));
                  }}
                />
                <Select
                  label={operatorLabel + nth}
                  value={condition.operator}
                  options={field?.operators ?? []}
                  onChange={(operator) =>
                    change(at, { ...condition, operator })
                  }
                />
                {field?.values ? (
                  <Select
                    label={valueLabel + nth}
                    value={condition.value}
                    options={field.values}
                    onChange={(value) => change(at, { ...condition, value })}
                  />
                ) : (
                  <span className={styles.typed}>
                    <TextField
                      label={valueLabel + nth}
                      hideLabel
                      value={condition.value}
                      onChange={(event) =>
                        change(at, {
                          ...condition,
                          value: event.target.value,
                        })
                      }
                    />
                  </span>
                )}
                <IconButton
                  data-remove
                  icon="close"
                  label={removeLabel + nth}
                  onClick={() => remove(at)}
                />
              </div>
            );
          })}
          <div className={styles.actions}>
            <Button data-add disabled={!fields.length} onClick={add}>
              <Icon name="plus" />
              {addLabel}
            </Button>
            {conditions.length > 0 && (
              <Button
                variant="quiet"
                onClick={() => {
                  next.current = "[data-add]";
                  onChange([]);
                }}
              >
                {clearLabel}
              </Button>
            )}
          </div>
        </>
      )}
    </div>
  );
}
