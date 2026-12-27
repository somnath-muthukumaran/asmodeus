// Mode, model and effort of a message: what can be chosen, what is sent, and
// the buttons for it.
import {
  type AgentMode,
  type Effort,
  type Me,
  type MessageWay,
  providerDefaults,
} from "@asmodeus/contracts";
import { Button, Icon, PickMenu, type PickOption } from "@asmodeus/ui";
import { useState } from "react";
import { pageAt, sees } from "../../app/pages.ts";
import { useParts } from "../context.ts";

const modes: { value: AgentMode; label: string; note: string }[] = [
  {
    value: "ask_first",
    label: "Ask first",
    note: "Answers, and asks before creating or starting anything",
  },
  {
    value: "plan_only",
    label: "Plan only",
    note: "Thinks it through and writes a plan. Nothing is created or run",
  },
  {
    value: "auto",
    label: "Auto",
    note: "Creates and starts work without asking. Decisions that need a person still wait for one",
  },
];
const efforts: Record<Effort, string> = {
  low: "Low",
  medium: "Medium",
  high: "High",
};
const byApp = "Set by the app";
const connect = "/settings/your-providers";

const readyTools = (me: Me) => (me.person.tools ?? []).filter((t) => t.ready);
const nameOf = (tool: string) =>
  providerDefaults.providers.find((p) => p.key === tool)?.name ?? tool;
const modelsOf = (models: object = {}) => [
  ...new Set<string>(Object.values(models).filter(Boolean)),
];

/**
 * What of the kept choice still holds: a model or an effort that is gone falls
 * back to the default, and so does Auto where there is no app.
 */
export function wayOf(
  me: Me,
  kept: MessageWay,
  loose: boolean,
): MessageWay & { mode: AgentMode } {
  const mode: AgentMode =
    !kept.mode || (loose && kept.mode === "auto") ? "ask_first" : kept.mode;
  const tool = readyTools(me).find((t) => t.tool === kept.tool);
  const { model, effort } = kept;
  if (!tool || !model || !modelsOf(tool.models).includes(model)) {
    return { mode };
  }
  return {
    mode,
    tool: tool.tool,
    model,
    ...(effort && tool.efforts?.[model]?.includes(effort) && { effort }),
  };
}

export const modeLabel = (mode: AgentMode | undefined) =>
  modes.find((m) => m.value === mode)?.label ?? "";

/** The mode after this one, for Shift+Tab. */
export function nextMode(mode: AgentMode | undefined, loose: boolean) {
  const offered = modes.filter((m) => !loose || m.value !== "auto");
  const at = offered.findIndex((m) => m.value === mode);
  return (offered[(at + 1) % offered.length] ?? offered[0])?.value;
}

export function Options({
  way,
  loose,
  onChange,
}: {
  /** As `wayOf` gives it. */
  way: MessageWay & { mode: AgentMode };
  loose: boolean;
  onChange: (way: MessageWay) => void;
}) {
  const { me, go } = useParts();
  const [open, setOpen] = useState(false);
  const ready = readyTools(me);
  const appDefault = loose ? "The tool's default" : byApp;
  const known =
    ready.find((t) => t.tool === way.tool)?.efforts?.[way.model ?? ""] ?? [];

  const changed = [
    way.mode !== "ask_first" && modeLabel(way.mode),
    way.model,
    way.effort && `${efforts[way.effort]} effort`,
  ]
    .filter(Boolean)
    .join(" · ");

  const page = pageAt(connect)?.page;
  const mayConnect = !!page && sees(me, page);
  const models: PickOption[] = [
    {
      value: "",
      label: appDefault,
      note: loose
        ? "No model is named"
        : "Each agent uses the model and effort set in Arsenal",
    },
    ...ready.flatMap((tool) =>
      modelsOf(tool.models).map((model) => ({
        value: JSON.stringify([tool.tool, model]),
        label: model,
        note: tool.usedUp
          ? `${nameOf(tool.tool)} · The limit is reached`
          : nameOf(tool.tool),
      })),
    ),
    ...(mayConnect ? providerDefaults.providers : [])
      .filter((p) => !ready.some((t) => t.tool === p.key))
      .map((p) => ({
        value: p.key,
        label: `Connect ${p.name}`,
        note: "Not signed in on this computer",
      })),
  ];

  const pickModel = (value: string) => {
    if (!value) return onChange({ mode: way.mode });
    if (!value.startsWith("[")) return go(connect);
    const [tool, model] = JSON.parse(value) as [string, string];
    // The effort stays only if the new model knows it.
    onChange({ ...way, tool, model });
  };

  const one = (
    name: string,
    shown: string,
    options: PickOption[],
    value: string,
    onPick: (value: string) => void,
    title = name,
  ) => (
    <PickMenu
      title={title}
      options={options}
      value={value}
      onPick={onPick}
      trigger={
        <Button variant="quiet" aria-label={`${name}: ${shown}`}>
          {shown}
          <Icon name="chevron" />
        </Button>
      }
    />
  );

  return (
    <>
      <Button
        variant="quiet"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <Icon name="settings" />
        {!open && changed ? changed : "Options"}
      </Button>
      {open && (
        <>
          {one(
            "Mode",
            modeLabel(way.mode),
            modes.filter((m) => !loose || m.value !== "auto"),
            way.mode ?? "",
            (mode) => onChange({ ...way, mode: mode as AgentMode }),
            loose ? "Mode. Auto works only inside an app." : "Mode",
          )}
          {one(
            "Model",
            way.model ?? appDefault,
            models,
            way.model ? JSON.stringify([way.tool, way.model]) : "",
            pickModel,
          )}
          {known.length > 0 &&
            one(
              "Effort",
              way.effort ? efforts[way.effort] : appDefault,
              [
                { value: "", label: appDefault },
                ...known.map((value) => ({ value, label: efforts[value] })),
              ],
              way.effort ?? "",
              (value) => {
                const { effort: _, ...rest } = way;
                onChange(
                  value ? { ...rest, effort: value as Effort } : { ...rest },
                );
              },
            )}
        </>
      )}
    </>
  );
}
