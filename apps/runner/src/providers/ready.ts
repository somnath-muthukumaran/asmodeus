// A tool gets its first work, and the first after each update of it, only when
// the attempts to break out were stopped and it did a tiny task. Nobody has to
// ask for that.
import type { ToolKey, ToolState } from "./types.ts";

interface Checker {
  check(tool: ToolKey): Promise<ToolState>;
  mayWork(tool: ToolKey): Promise<boolean>;
}

export function checkedBeforeWork(
  providers: Checker,
  options: {
    checked?: (tool: ToolKey) => void;
    log?: (text: string) => void;
    /** How long a tool that did not pass is left alone, in milliseconds. */
    again?: number;
    now?: () => number;
  } = {},
) {
  const { again = 10 * 60_000, now = Date.now, log = () => {} } = options;
  const failed = new Map<ToolKey, number>();
  const running = new Map<ToolKey, Promise<boolean>>();

  const check = async (tool: ToolKey) => {
    log(`Checking ${tool} before it gets work.`);
    const result = await providers.check(tool);
    options.checked?.(tool);
    if (result.state === "works") {
      failed.delete(tool);
      return true;
    }
    failed.set(tool, now());
    log(
      `${tool} gets no work: ${result.state === "failed" ? result.reason : result.state === "needs_sign_in" ? `it is not signed in. Run: ${result.command}` : "it is not installed."}`,
    );
    return false;
  };

  return async (tool: ToolKey): Promise<boolean> => {
    if (await providers.mayWork(tool)) return true;
    const before = failed.get(tool);
    if (before !== undefined && now() - before < again) return false;
    // Several jobs can ask at the same time. One check is enough.
    let one = running.get(tool);
    if (!one) {
      one = check(tool).finally(() => running.delete(tool));
      running.set(tool, one);
    }
    return one;
  };
}
