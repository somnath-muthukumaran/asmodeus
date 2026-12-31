import type { PeopleList } from "@asmodeus/contracts";
import { useLoaded, useSession } from "../../../lib/session.ts";
import { useRun } from "../../home/useRun.ts";

export function usePeople() {
  const { api } = useSession();
  const { data, error, reload } = useLoaded<PeopleList>("/people/details", [
    "person",
    "app",
  ]);
  const { busy, refused, run } = useRun();
  /** Sends something about one person, and reads the list again. */
  const send = async (
    method: "POST" | "PATCH" | "PUT" | "DELETE",
    id: string,
    path = "",
    body?: object,
  ) => {
    await api.request(`/people/${encodeURIComponent(id)}${path}`, {
      method,
      ...(body && { body }),
    });
    reload();
  };
  return { data, error, reload, busy, refused, run, send };
}

export type Send = ReturnType<typeof usePeople>["send"];
export type Run = ReturnType<typeof usePeople>["run"];
