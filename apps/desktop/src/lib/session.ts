// What every page needs to read and to act: the server, the connection, the
// outbox, and the data that was loaded last.
import type { Event, Me } from "@asmodeus/contracts";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { type Api, ApiError } from "../app/api.ts";
import type { Connection } from "./connection.ts";
import { Outbox } from "./outbox.ts";

/** Hears of every event, and of nothing in particular after a break. */
export type Listen = (hear: (event?: Event) => void) => () => void;

export type Session = {
  api: Api;
  connection: Connection;
  outbox: Outbox;
  listen: Listen;
  /** The last answer for each path, of this person. */
  last: Map<string, unknown>;
};

export const SessionContext = createContext<Session | undefined>(undefined);

export function useSession(): Session {
  const session = useContext(SessionContext);
  if (!session) throw new Error("This stands outside the frame.");
  return session;
}

/** The session of the person who is signed in. The frame keeps it. */
export function useOwnSession(
  { api, listen, connection }: Omit<Session, "outbox" | "last">,
  me: Me | undefined,
  say: (message: string) => void,
): Session | undefined {
  const person = me?.person.id;
  const own = useMemo(
    () =>
      person === undefined
        ? undefined
        : {
            last: new Map<string, unknown>(),
            outbox: new Outbox(api, person, ({ what }, why) =>
              say(
                why
                  ? `${what} was not done. ${why instanceof ApiError ? why.message : ""}`
                  : `${what} is sent now.`,
              ),
            ),
          },
    [api, person, say],
  );
  useEffect(() => {
    own?.outbox.start();
    return () => own?.outbox.end();
  }, [own]);

  const { state } = connection;
  const before = useRef(state);
  useEffect(() => {
    const back = before.current !== "online" && state === "online";
    before.current = state;
    if (!back || !own) return;
    const wrote = own.outbox.size() > 0;
    void own.outbox.flush().then(() => {
      const sent = wrote && own.outbox.size() === 0;
      say(`Connected again.${sent ? " Everything you wrote is sent." : ""}`);
    });
  }, [state, own, say]);

  return useMemo(
    () => own && { ...own, api, listen, connection },
    // The parts of the connection, because it is a new object each time.
    [own, api, listen, connection.state, connection.wait],
  );
}

/** Events this close together lead to one request. */
const together = 100;

/**
 * Reads a path, and again when something of these kinds has changed. Without a
 * connection the last answer stays. Without a path there is nothing to read.
 */
export function useLoaded<T>(
  path: string | undefined,
  objects: Event["object"][],
) {
  const { api, last, listen } = useSession();
  const [, redraw] = useState(0);
  const [failed, setFailed] = useState<{ path: string; text: string }>();
  const kinds = objects.join();

  const load = useCallback(async () => {
    if (path === undefined) return;
    try {
      last.set(path, await api.request<T>(path));
      setFailed(undefined);
    } catch (reason) {
      const said = reason instanceof ApiError;
      // What a person may no longer see does not stay on the screen.
      if (said && reason.code !== "internal") last.delete(path);
      setFailed({
        path,
        text: said ? reason.message : "The server does not answer.",
      });
    }
    redraw((n) => n + 1);
  }, [api, last, path]);

  useEffect(() => {
    let waiting: ReturnType<typeof setTimeout> | undefined;
    const wanted = kinds.split(",");
    const stop = listen((event) => {
      if (event && !wanted.includes(event.object)) return;
      if (waiting !== undefined) return;
      waiting = setTimeout(() => {
        waiting = undefined;
        void load();
      }, together);
    });
    void load();
    return () => {
      stop();
      clearTimeout(waiting);
    };
  }, [listen, load, kinds]);

  const data =
    path === undefined ? undefined : (last.get(path) as T | undefined);
  const error = failed && failed.path === path ? failed.text : undefined;
  return {
    data,
    /** Only when there is nothing to show. */
    error: data === undefined ? error : undefined,
    loading: path !== undefined && data === undefined && !error,
    /** What is shown may be older than what the server has. */
    old: data !== undefined && error !== undefined,
    reload: () => void load(),
  };
}
