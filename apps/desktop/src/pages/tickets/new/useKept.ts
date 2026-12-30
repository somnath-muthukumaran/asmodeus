// The files of the ticket that is being written. They are kept for the person
// until the ticket takes them.
import { useMemo, useState } from "react";
import type { Api } from "../../../app/api.ts";
import { useFiles } from "../../../files/useFiles.ts";
import { useSession } from "../../../lib/session.ts";
import { useParts } from "../../../parts/context.ts";

export function useKept() {
  const { me } = useParts();
  const { api } = useSession();
  // The person may keep other files too: only those added here count.
  const [own, setOwn] = useState<string[]>([]);
  const watched = useMemo<Api>(
    () => ({
      ...api,
      request: (path, init) => api.request(path, init),
      upload: async <T>(...args: Parameters<Api["upload"]>) => {
        const value = await api.upload<T>(...args);
        setOwn((all) => [...all, (value as { id: string }).id]);
        return value;
      },
    }),
    [api],
  );
  const hook = useFiles(watched, "person", me.person.id);
  // What is on its way or did not arrive has no say about agents yet.
  const files = hook.files.filter(
    (f) =>
      f.progress !== undefined ||
      f.forAgent === undefined ||
      own.includes(f.id),
  );
  return {
    files,
    ids: files.filter((f) => own.includes(f.id)).map((f) => f.id),
    busy: hook.busy,
    add: (chosen: File[]) => hook.onFiles?.(chosen),
    remove: (id: string) => hook.onRemove?.(id),
    retry: (id: string) => hook.onRetry?.(id),
  };
}

export type Kept = ReturnType<typeof useKept>;
