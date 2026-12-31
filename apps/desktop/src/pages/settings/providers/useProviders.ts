import type { ProviderList, ProviderRules } from "@asmodeus/contracts";
import { useLoaded, useSession } from "../../../lib/session.ts";
import { useParts } from "../../../parts/context.ts";
import { useRun } from "../../home/useRun.ts";

export function useProviders() {
  const { api } = useSession();
  const { done } = useParts();
  const { data, error, reload } = useLoaded<ProviderList>("/providers", [
    "organisation",
    "person",
  ]);
  const { busy, refused, run } = useRun();
  const put = async (rules: ProviderRules) => {
    await api.request("/provider-rules", { method: "PUT", body: rules });
    reload();
  };
  /** Changes the rules at once, says what was done and offers to undo it. */
  const change = async (rules: ProviderRules, said: string) => {
    const before = data?.rules;
    await put(rules);
    done(said, before && (() => put(before)));
  };
  return { data, error, reload, busy, refused, run, change };
}

export type Change = ReturnType<typeof useProviders>["change"];
export type Run = ReturnType<typeof useProviders>["run"];
