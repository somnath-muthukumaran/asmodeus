// The files of something that is being written and does not exist yet. They are
// kept for the person until it takes them.
import { useMemo, useRef } from "react";
import type { Api } from "../app/api.ts";
import { useSession } from "../lib/session.ts";
import { useParts } from "../parts/context.ts";
import { useFiles } from "./useFiles.ts";

/** `own` are the ids of what was added here, `onOwn` hears of one more. */
export function useKept(own: string[], onOwn: (id: string) => void) {
  const { me } = useParts();
  const { api } = useSession();
  // An upload ends later, and tells whoever listens then.
  const tell = useRef(onOwn);
  tell.current = onOwn;
  const watched = useMemo<Api>(
    () => ({
      ...api,
      request: async <T>(...args: Parameters<Api["request"]>) => {
        const value = await api.request<T>(...args);
        if (args[0] === "/attachments/link")
          tell.current((value as { id: string }).id);
        return value;
      },
      upload: async <T>(...args: Parameters<Api["upload"]>) => {
        const value = await api.upload<T>(...args);
        tell.current((value as { id: string }).id);
        return value;
      },
    }),
    [api],
  );
  const hook = useFiles(watched, "person", me.person.id);
  // The person may keep other files too: only those added here count. What is on
  // its way or did not arrive has no say about agents yet.
  const files = hook.files.filter(
    (f) =>
      f.progress !== undefined ||
      f.forAgent === undefined ||
      own.includes(f.id),
  );
  return {
    ...hook,
    files,
    ids: files.filter((f) => own.includes(f.id)).map((f) => f.id),
  };
}

export type Kept = ReturnType<typeof useKept>;
