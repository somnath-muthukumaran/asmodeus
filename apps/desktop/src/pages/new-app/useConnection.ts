// What the server knows about the code that is being looked at. Nothing tells of
// a change, so it is asked for again while something happens.
import type {
  ConnectCode,
  Connection,
  ConnectionStep,
} from "@asmodeus/contracts";
import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError } from "../../app/api.ts";
import { useSession } from "../../lib/session.ts";
import { plain } from "../../parts/asking.tsx";
import { busyStates } from "./words.ts";

/** How often to look while something happens, in milliseconds. */
const every = 1000;

export function useConnection(id: string, keep: (id: string) => void) {
  const { api, connection: line } = useSession();
  const [connection, setConnection] = useState<Connection>();
  /** It is not there any more, for example after a new start of the server. */
  const [gone, setGone] = useState(false);
  const [refused, setRefused] = useState<string>();
  const [busy, setBusy] = useState(false);
  // Only the answer to the newest question counts.
  const asked = useRef(0);
  const running = useRef(false);
  const here = useRef(true);
  const current = useRef(id);
  current.current = id;
  const kept = useRef(keep);
  kept.current = keep;

  const lost = useCallback(() => {
    asked.current++;
    setConnection(undefined);
    setGone(true);
    kept.current("");
  }, []);

  const said = useCallback(
    (reason: unknown) => {
      if (reason instanceof ApiError && reason.code === "not_found") lost();
      else setRefused(plain(reason));
    },
    [lost],
  );

  const load = useCallback(async () => {
    const mine = ++asked.current;
    try {
      const now = await api.request<Connection>(
        `/connections/${current.current}`,
      );
      if (mine !== asked.current) return;
      setConnection(now);
      setRefused(undefined);
    } catch (reason) {
      if (mine === asked.current) said(reason);
    }
  }, [api, said]);

  const offline = line.wait !== undefined;
  const known = connection?.id === id ? connection : undefined;
  useEffect(() => {
    if (id && !known && !offline) void load();
  }, [id, !known, offline, load]);

  const happens = !!known && busyStates.includes(known.state);
  useEffect(() => {
    if (!happens) return;
    const timer = setInterval(() => void load(), every);
    return () => clearInterval(timer);
  }, [happens, load]);

  // Leaving forgets what was found. A page that only comes anew does not.
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
      queueMicrotask(() => {
        if (here.current || !current.current) return;
        forgetAt(current.current);
        kept.current("");
      });
    };
  }, []);

  const forgetAt = (old: string) =>
    void api
      .request(`/connections/${old}`, { method: "DELETE" })
      .catch(() => {});

  const send = async (request: () => Promise<Connection>) => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setRefused(undefined);
    try {
      const now = await request();
      // The person left while it was on its way.
      if (!here.current) return forgetAt(now.id);
      asked.current++;
      setGone(false);
      setConnection(now);
      current.current = now.id;
      kept.current(now.id);
    } catch (reason) {
      said(reason);
    } finally {
      running.current = false;
      setBusy(false);
    }
  };

  return {
    connection: known,
    gone,
    refused,
    busy,
    reload: () => void load(),
    lost,
    look: (from: string) =>
      void send(() =>
        api.request<Connection>("/connections", {
          method: "POST",
          body: { from } satisfies ConnectCode,
        }),
      ),
    /** Reads the repositories that an app has already. */
    lookAgain: (appId: string, from: string) =>
      void send(() =>
        api.request<Connection>("/connections", {
          method: "POST",
          body: { from, appId } satisfies ConnectCode,
        }),
      ),
    step: (body: ConnectionStep) =>
      void send(() =>
        api.request<Connection>(`/connections/${current.current}`, {
          method: "POST",
          body,
        }),
      ),
    forget: () => {
      if (current.current) forgetAt(current.current);
      asked.current++;
      current.current = "";
      setConnection(undefined);
      setGone(false);
      setRefused(undefined);
      kept.current("");
    },
  };
}
