// What the frame knows from the server: who the person is and what waits.
import type { Counts, Event, Me } from "@asmodeus/contracts";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Listen } from "../lib/session.ts";
import { ApiError, createApi } from "./api.ts";

/** Events this close together lead to one request. */
const together = 100;
const longest = 30;

export type Server = {
  me?: Me;
  counts?: Counts;
  /** Set while there is no connection. `seconds` is left out while trying. */
  offline?: { seconds?: number };
  /** The server answered, but with an error. */
  error?: string;
  /** What comes before the app: signing in to a team server, or joining. */
  gate?: "sign_in" | "join";
};

const gates = { not_signed_in: "sign_in", not_allowed: "join" } as const;
/** Whether an answer about the person says that they have to come in first. */
const gateOf = (reason: unknown) =>
  reason instanceof ApiError
    ? gates[reason.code as keyof typeof gates]
    : undefined;

export function useServer(url: string, secret: string) {
  const [server, setServer] = useState<Server>({});
  const again = useRef(() => {});
  const enter = useRef(() => {});
  const api = useMemo(() => createApi(url, secret), [url, secret]);
  const hearers = useRef(new Set<Parameters<Listen>[0]>());

  useEffect(() => {
    const tell = (event?: Event) => {
      for (const hear of hearers.current) hear(event);
    };
    let ended = false;
    let socket: WebSocket | undefined;
    let next: ReturnType<typeof setTimeout> | undefined;
    let delay = 1;
    let gated = false;
    const set = (part: Partial<Server>) => {
      if (!ended) setServer((now) => ({ ...now, ...part }));
    };

    // Only the answer to the newest question counts.
    const newest = <T>(path: string, keep: (value: T) => Partial<Server>) => {
      let asked = 0;
      return async () => {
        const mine = ++asked;
        const value = await api.request<T>(path);
        if (mine === asked) set(keep(value));
      };
    };
    const askMe = newest<Me>("/me", (me) => ({ me }));
    const askCounts = newest<Counts>("/counts", (counts) => ({ counts }));

    // Closing leads to a new try, which asks everything again.
    const failed = (ws: WebSocket) => (reason: unknown) => {
      if (reason instanceof ApiError) set({ error: reason.message });
      ws.close();
    };

    const soon = (ask: () => Promise<void>) => {
      let waiting: ReturnType<typeof setTimeout> | undefined;
      return (ws: WebSocket) => {
        if (waiting !== undefined) return;
        waiting = setTimeout(() => {
          waiting = undefined;
          if (!ended) ask().catch(failed(ws));
        }, together);
      };
    };
    const meSoon = soon(askMe);
    const countsSoon = soon(askCounts);

    const connect = () => {
      clearTimeout(next);
      setServer((now) => (now.offline ? { ...now, offline: {} } : now));
      const ws = api.live();
      socket = ws;
      // Listens first and then asks, so that no change is missed.
      ws.onopen = () => {
        Promise.all([askMe(), askCounts()]).then(() => {
          delay = 1;
          if (ws.readyState === WebSocket.OPEN && !ended) {
            setServer(({ me, counts }) => ({
              ...(me && { me }),
              ...(counts && { counts }),
            }));
            // Something may have been missed during the break.
            tell();
          }
        }, failed(ws));
      };
      ws.onmessage = ({ data }) => {
        const event = JSON.parse(String(data)) as Event;
        const { object } = event;
        tell(event);
        if (object === "organisation" || object === "person") meSoon(ws);
        if (
          object === "decision" ||
          object === "job" ||
          object === "stage_run" ||
          // Who stands in for somebody decides more.
          object === "person"
        ) {
          countsSoon(ws);
        }
      };
      ws.onclose = async () => {
        if (ended || socket !== ws) return;
        // A browser does not say why it was refused, but the server does.
        try {
          await api.request<Me>("/me");
        } catch (reason) {
          const gate = gateOf(reason);
          if (gate && !ended && socket === ws) {
            gated = true;
            // Nothing of the person before stays on the screen.
            setServer({ gate });
            return;
          }
        }
        if (ended || socket !== ws) return;
        set({ offline: { seconds: delay } });
        next = setTimeout(connect, delay * 1000);
        delay = Math.min(delay * 2, longest);
      };
    };

    again.current = () => {
      // Not while a try is under way.
      if (!gated && socket?.readyState === WebSocket.CLOSED) connect();
    };
    enter.current = () => {
      gated = false;
      delay = 1;
      setServer({});
      connect();
    };
    connect();
    return () => {
      ended = true;
      clearTimeout(next);
      socket?.close();
    };
  }, [api]);

  return {
    ...server,
    api,
    listen: useCallback<Listen>((hear) => {
      hearers.current.add(hear);
      return () => hearers.current.delete(hear);
    }, []),
    /** After signing in, joining or signing out. */
    enter: useCallback(() => enter.current(), []),
    retry: useCallback(() => again.current(), []),
  };
}
