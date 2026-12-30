// Made-up answers for the first look at the coding tools. Checked again and
// again, each tool ends up working, and on the way every answer is seen once.
import { setTimeout as sleep } from "node:timers/promises";
import type { ToolCheckResult } from "@asmodeus/contracts";

const failed: ToolCheckResult = {
  found: "failed",
  version: "1.0",
  reason: "The tiny task got no answer. Check your connection.",
};
const steps: Record<string, ToolCheckResult[]> = {
  claude: [
    { found: "works", version: "2.0", models: ["Opus", "Sonnet", "Haiku"] },
  ],
  codex: [
    { found: "needs_sign_in", version: "1.0", commands: ["codex login"] },
    failed,
    { found: "works", version: "1.0", models: ["GPT-5"] },
  ],
  opencode: [
    {
      found: "not_installed",
      commands: [
        "curl -fsSL https://opencode.ai/install | bash",
        "opencode auth login",
      ],
    },
    {
      found: "needs_sign_in",
      version: "1.0",
      commands: ["opencode auth login"],
    },
    { found: "works", version: "1.0", models: ["Qwen 3 Coder"] },
  ],
};

export function createMadeUpChecks(time = 1200) {
  const seen = new Map<string, number>();
  return async (tool: string): Promise<ToolCheckResult> => {
    const all = steps[tool] ?? [failed];
    const at = Math.min(seen.get(tool) ?? 0, all.length - 1);
    seen.set(tool, at + 1);
    await sleep(time);
    return all[at] as ToolCheckResult;
  };
}
