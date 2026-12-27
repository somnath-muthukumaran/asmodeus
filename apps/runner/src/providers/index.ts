// What the rest of the runner may use.
import type { ModelPrice } from "@asmodeus/contracts";
import { type CheckOptions, createChecker } from "./check.ts";
import { listModels } from "./models.ts";
import { openCodePrices } from "./prices.ts";
import { type Surroundings, startRun } from "./run.ts";
import { findTool } from "./tools.ts";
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
    /** The list prices that the tool names itself. The others name none. */
    async prices(tool: ToolKey, models: string[]): Promise<ModelPrice[]> {
      if (tool !== "opencode" || !models.length) return [];
      const path = await findTool(tool, around.env);
      if (!path) return [];
      const asking = { env: around.env, limit: 10_000 };
      const prices = await openCodePrices(path, models, asking);
      return [...prices].map(([model, price]) => ({ model, ...price }));
    },
    start: (run: StartOptions) => startRun(around, run),
  };
}
