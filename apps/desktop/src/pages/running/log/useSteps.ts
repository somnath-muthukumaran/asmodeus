// The steps of a run. They come with no event, so they are asked for again and
// again while the agent works.
import type { RunStep, RunSteps } from "@asmodeus/contracts";
import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError } from "../../../app/api.ts";
import { useSession } from "../../../lib/session.ts";
import type { Gap } from "./lines.ts";

const every = 2000;

type Read = {
  steps: RunStep[];
  gaps: Gap[];
  /** Everything there was has come at least once. */
  loaded: boolean;
  deleted: boolean;
  error: string | undefined;
};

const nothing: Read = {
  steps: [],
  gaps: [],
  loaded: false,
  deleted: false,
  error: undefined,
};

export function useSteps(jobId: string, working: boolean) {
  const { api, connection } = useSession();
  const [read, setRead] = useState(nothing);
  const kept = useRef({
    steps: [] as RunStep[],
    gaps: [] as Gap[],
    busy: false,
    again: false,
    over: false,
    lost: undefined as number | undefined,
  });

  const pull = useCallback(async () => {
    const own = kept.current;
    if (own.busy) {
      own.again = true;
      return;
    }
    own.busy = true;
    try {
      do {
        own.again = false;
        // How many came after a time without the connection.
        const lost = own.steps.length ? own.lost : undefined;
        const began = own.steps.length;
        let more = true;
        let deleted = false;
        while (more && !own.over) {
          const after = own.steps.at(-1)?.number ?? 0;
          const page = await api.request<RunSteps>(
            `/jobs/${jobId}/steps?after=${after}`,
          );
          for (const step of page.steps) own.steps.push(step);
          more = page.more && page.steps.length > 0;
          deleted = !!page.deleted;
          if (more) {
            const steps = [...own.steps];
            setRead((old) => ({ ...old, steps, error: undefined }));
          }
        }
        if (own.over) return;
        const next = own.steps[began];
        if (lost !== undefined && next) {
          own.gaps = [
            ...own.gaps,
            {
              before: next.number,
              at: next.at,
              seconds: Math.max(1, Math.round((Date.now() - lost) / 1000)),
              count: own.steps.length - began,
            },
          ];
        }
        own.lost = undefined;
        setRead({
          steps: [...own.steps],
          gaps: own.gaps,
          loaded: true,
          deleted,
          error: undefined,
        });
      } while (own.again);
    } catch (reason) {
      own.lost ??= Date.now();
      setRead((old) => ({
        ...old,
        error:
          reason instanceof ApiError
            ? reason.message
            : "The server does not answer.",
      }));
    } finally {
      own.busy = false;
    }
  }, [api, jobId]);

  useEffect(() => {
    const own = kept.current;
    own.over = false;
    return () => {
      own.over = true;
    };
  }, []);

  // At the start, and when the connection is back.
  const online = connection.state === "online";
  useEffect(() => {
    if (online) void pull();
    else kept.current.lost ??= Date.now();
  }, [online, pull]);

  // Once more when it has ended, for the last steps.
  const worked = useRef(false);
  useEffect(() => {
    if (worked.current && !working) void pull();
    worked.current = working;
  }, [working, pull]);

  useEffect(() => {
    if (!working || !online) return;
    const timer = setInterval(() => {
      if (document.visibilityState !== "hidden") void pull();
    }, every);
    return () => clearInterval(timer);
  }, [working, online, pull]);

  return { ...read, reload: () => void pull() };
}
