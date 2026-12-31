// What is known of the coding tools on the computer of the person.
import type { ToolCheck, ToolChecks } from "@asmodeus/contracts";
import { useEffect, useRef } from "react";
import { useLoaded, useSession } from "../../lib/session.ts";
import { useRun } from "../../pages/home/useRun.ts";

/** How often to look while a tool is being checked, in milliseconds. */
const every = 1000;

/** What nobody has looked at since the server started is not known. */
export type KnownCheck = Omit<ToolCheck, "state"> & {
  state: ToolCheck["state"] | "unknown";
};

/**
 * Each check is a tiny task that uses a plan. By itself only `look` starts one,
 * once, for tools of which nothing is known.
 */
export function useToolChecks(keys: string[], look = false) {
  const { api } = useSession();
  const { data, error, reload } = useLoaded<ToolChecks>("/tool-checks", []);
  const { refused, run } = useRun();
  const known = data?.tools ?? [];
  const checks = keys.map(
    (key): KnownCheck =>
      known.find((one) => one.tool === key) ?? {
        tool: key,
        state: look || !data ? "checking" : "unknown",
      },
  );
  const check = (tools: string[]) =>
    run(async () => {
      await api.request("/tool-checks", { method: "POST", body: { tools } });
      reload();
    });

  const missing =
    data && look
      ? keys.filter((key) => !known.some((one) => one.tool === key))
      : [];
  const asked = useRef(false);
  useEffect(() => {
    if (!missing.length || asked.current) return;
    asked.current = true;
    check(missing);
  }, [missing.length]);

  const checking = checks.some((one) => one.state === "checking");
  useEffect(() => {
    if (!data || !checking) return;
    const timer = setInterval(reload, every);
    return () => clearInterval(timer);
  }, [!data, checking, reload]);

  return { checks, check, checking, error, reload, refused };
}
