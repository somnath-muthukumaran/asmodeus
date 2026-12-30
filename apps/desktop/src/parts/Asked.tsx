// What a page reads only when the person may see it.
import type { Event } from "@asmodeus/contracts";
import type { ReactNode } from "react";
import { pages, sees } from "../app/pages.ts";
import { useLoaded } from "../lib/session.ts";
import { useParts } from "./context.ts";

/** Says whether the person sees the page at this path. */
export function useSeen() {
  const { me } = useParts();
  return (path: string) => {
    const page = pages.find((p) => p.path === path);
    return !!page && sees(me, page);
  };
}

export type Loaded<T> = ReturnType<typeof useLoaded<T>> | undefined;

/** Asks only when `when` holds: what a person may not see is not asked for. */
export function Asked<T>(props: {
  when: boolean;
  path: string;
  kinds: Event["object"][];
  children: (loaded: Loaded<T>) => ReactNode;
}) {
  return props.when ? <Ask {...props} /> : props.children(undefined);
}

function Ask<T>({
  path,
  kinds,
  children,
}: {
  path: string;
  kinds: Event["object"][];
  children: (loaded: Loaded<T>) => ReactNode;
}) {
  return children(useLoaded<T>(path, kinds));
}
