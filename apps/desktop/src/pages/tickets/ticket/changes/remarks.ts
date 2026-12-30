// What a person says about the code: comments on lines, and what happens with a
// finding. One command at a time, each through the outbox.
import type { PersonShort, Remark } from "@asmodeus/contracts";
import { useRef, useState } from "react";
import { ApiError } from "../../../../app/api.ts";
import { useLoaded, useSession } from "../../../../lib/session.ts";
import { plain } from "../../../../parts/asking.tsx";
import { useParts } from "../../../../parts/context.ts";

export type Remarks = ReturnType<typeof useRemarks>;

export function useRemarks(
  ticketId: string,
  mayRemark: boolean,
  reload: () => void,
) {
  const { outbox, connection } = useSession();
  const { me } = useParts();
  const people = useLoaded<PersonShort[]>("/people", ["person"]).data ?? [];
  const running = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ of: string; text: string }>();
  const online = connection.state === "online";

  /** Says whether the server took it. `of` is where a refusal is shown. */
  const send = async (
    of: string,
    path: string,
    body: Record<string, unknown>,
    what: string,
  ) => {
    if (running.current) return false;
    running.current = true;
    setBusy(true);
    setError(undefined);
    try {
      await outbox.command(path, body, what);
      return true;
    } catch (reason) {
      const stale =
        reason instanceof ApiError && reason.code === "out_of_date"
          ? "This has changed since you looked. Look at it again."
          : plain(reason);
      setError({ of, text: stale });
      return false;
    } finally {
      running.current = false;
      setBusy(false);
      reload();
    }
  };

  const nameOf = (id: string) =>
    id === me.person.id
      ? "You"
      : (people.find((p) => p.id === id)?.name ?? "Somebody");

  return {
    mayRemark,
    online,
    busy,
    error: (of: string) => (error?.of === of ? error.text : undefined),
    nameOf,
    /** Whether this person may still take it back. */
    mayUndo: (remark: Remark) =>
      mayRemark && remark.personId === me.person.id && !remark.sentAt,
    settle: (findingId: string, how: "give" | "dismiss", note?: string) =>
      send(
        findingId,
        "/commands/settle-finding",
        { ticketId, findingId, how, ...(note && { note }) },
        how === "give" ? "Giving a finding to the agent" : "Dismissing",
      ),
    comment: (
      of: string,
      place: {
        repositoryId: string;
        path: string;
        line: number;
        commit: string;
      },
      text: string,
    ) =>
      send(
        of,
        "/commands/comment",
        { ticketId, ...place, text },
        "The comment",
      ),
    takeBack: (of: string, remarkId: string) =>
      send(of, "/commands/take-back", { remarkId }, "Taking it back"),
  };
}
