import type { Event } from "@asmodeus/contracts";
import type { ReactNode } from "react";
import { useLoaded } from "../../../lib/session.ts";

export type Loaded<T> = ReturnType<typeof useLoaded<T>> | undefined;

type Props<T> = {
  when: boolean;
  path: string;
  kinds: Event["object"][];
  children: (loaded: Loaded<T>) => ReactNode;
};

/** Asks only when `when` holds: what a person may not see is not asked for. */
export function Asked<T>(props: Props<T>) {
  return props.when ? <Ask {...props} /> : props.children(undefined);
}

function Ask<T>({ path, kinds, children }: Props<T>) {
  return children(useLoaded<T>(path, kinds));
}
