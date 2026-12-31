// The one action of a page that has nothing on it yet.
import { Button } from "@asmodeus/ui";
import { useParts } from "../../../parts/context.ts";

/** Work begins with a sentence on Home. */
export function ToHome({ label = "Go to Home" }: { label?: string }) {
  const { go } = useParts();
  return <Button onClick={() => go("/?new")}>{label}</Button>;
}
