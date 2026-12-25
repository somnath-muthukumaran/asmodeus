// Which models each tool has, and which one stands for each size.
import { randomUUID } from "node:crypto";
import { mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { connectRun, type Surroundings } from "./run.ts";
import type { ListedModel } from "./service.ts";
import type { ModelSize, ToolKey } from "./types.ts";

export type { ListedModel } from "./service.ts";

export async function listModels(
  around: Surroundings,
  tool: ToolKey,
): Promise<ListedModel[]> {
  const id = randomUUID();
  const dir = join(around.data, "asking", id);
  const folder = join(dir, "folder");
  await mkdir(folder, { recursive: true, mode: 0o700 });
  try {
    const place = { id, folder, home: join(dir, "home") };
    const connection = await connectRun(around, tool, place, () => {});
    try {
      return await connection.service.models(folder);
    } finally {
      await connection.close();
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

export interface Choice {
  tool: ToolKey;
  model: string;
}

export type Sizes = Partial<Record<ModelSize, Choice>>;

const sizes: ModelSize[] = ["small", "standard", "strong"];
const families: Record<ModelSize, string> = {
  small: "haiku",
  standard: "sonnet",
  strong: "opus",
};

/**
 * The sizes when one tool is connected. Only Claude Code names its sizes. The
 * others get their own default model for all three.
 */
export function defaultSizes(tool: ToolKey, listed: ListedModel[]): Sizes {
  const usual =
    listed.find((model) => model.isDefault) ??
    // OpenCode lists its free models, which need no account, under its own name.
    listed.find(
      (model) => tool !== "opencode" || !model.key.startsWith("opencode/"),
    ) ??
    listed[0];
  const result: Sizes = {};
  for (const size of sizes) {
    // The list names the newest first.
    const family =
      tool === "claude"
        ? listed.find(
            (model) =>
              model.key.includes(families[size]) && !model.key.includes("["),
          )
        : undefined;
    const model = family ?? usual;
    if (model) result[size] = { tool, model: model.key };
  }
  return result;
}

export interface Picked extends Choice {
  /** The size whose model is used. */
  size: ModelSize;
  asked: ModelSize;
  /** Chosen models that no longer exist. */
  gone: (Choice & { size: ModelSize })[];
}

/** The model for a size: that of the same size or of a higher one, never lower. */
export function pickModel(
  asked: ModelSize,
  chosen: Sizes,
  listed: Partial<Record<ToolKey, string[]>>,
): Picked | undefined {
  const gone: Picked["gone"] = [];
  for (const size of sizes.slice(sizes.indexOf(asked))) {
    const choice = chosen[size];
    if (!choice) continue;
    if (listed[choice.tool]?.includes(choice.model))
      return { ...choice, size, asked, gone };
    gone.push({ ...choice, size });
  }
  return undefined;
}
