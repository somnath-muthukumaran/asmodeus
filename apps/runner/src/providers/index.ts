// What the rest of the runner may use.
import { type CheckOptions, createChecker } from "./check.ts";
import { listModels } from "./models.ts";
import { type Surroundings, startRun } from "./run.ts";
import type { StartOptions, ToolKey } from "./types.ts";

export type { CheckOptions } from "./check.ts";
export {
  type Choice,
  defaultSizes,
  type ListedModel,
  type Picked,
  pickModel,
  type Sizes,
} from "./models.ts";
export type { Surroundings } from "./run.ts";
export {
  abilities,
  findTool,
  installSteps,
  signInCommands,
  toolInfo,
  toolKeys,
  toolPrograms,
} from "./tools.ts";
export type * from "./types.ts";

export function createProviders(
  around: Surroundings,
  options: CheckOptions = {},
) {
  return {
    ...createChecker(around, options),
    models: (tool: ToolKey) => listModels(around, tool),
    start: (run: StartOptions) => startRun(around, run),
  };
}
