// How careful the work on an app can be, as the organisation has set it.
import {
  type StrategyList,
  type StrategyRow,
  strategyDefaults,
} from "@asmodeus/contracts";
import { useLoaded } from "../lib/session.ts";

export const strategiesPath = "/strategies";

/** What comes with the app, until the server has answered. */
const usual: StrategyRow[] = Object.entries(strategyDefaults.strategies).map(
  ([key, strategy]) => ({ key, base: key, edited: false, strategy }),
);

export function useStrategies() {
  const list = useLoaded<StrategyList>(strategiesPath, ["organisation", "app"]);
  const rows = list.data?.strategies ?? usual;
  const at = (key: string | undefined) => rows.find((row) => row.key === key);
  return { ...list, rows, at };
}
