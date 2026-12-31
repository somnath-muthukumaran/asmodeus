// Sends a change of the strategies. The answer is the whole list, so that the
// page shows it at once.
import type { StrategyList } from "@asmodeus/contracts";
import { useSession } from "../../../lib/session.ts";
import { strategiesPath } from "../../../parts/strategies.ts";

export function useSend() {
  const { api, last } = useSession();
  return async (
    method: "POST" | "PUT" | "DELETE",
    path: string,
    body?: object,
  ) => {
    const list = await api.request<StrategyList>(path, {
      method,
      ...(body && { body }),
    });
    last.set(strategiesPath, list);
    return list;
  };
}

export const pathOf = (key: string) =>
  `${strategiesPath}/${encodeURIComponent(key)}`;
