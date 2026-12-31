// What a page needs to talk to the Designer about an idea: what was said and
// drawn, what the next message points at, and the ways to ask, stop and undo.
import type {
  DesignChat,
  Drawing,
  Message,
  ScreenPart,
} from "@asmodeus/contracts";
import { useState } from "react";
import { useLoaded, useSession } from "../../../../lib/session.ts";
import { plain } from "../../../../parts/asking.tsx";
import { useParts } from "../../../../parts/context.ts";
import { later } from "../../../home/useRun.ts";

export const samePart = (a: ScreenPart, b: ScreenPart) =>
  a.screenId === b.screenId && a.fileState === b.fileState && a.text === b.text;

export const isBusy = ({ step }: Message) =>
  step === "waiting" || step === "drawing";

export function useDesigner(ideaId: string) {
  const { done } = useParts();
  const { outbox, connection } = useSession();
  const chat = useLoaded<DesignChat>(`/ideas/${ideaId}/design-chat`, [
    "message",
    "drawing",
    "chat",
  ]);
  const [points, setPoints] = useState<ScreenPart[]>([]);

  const send = async (
    path: string,
    body: Record<string, unknown>,
    what: string,
  ) => {
    try {
      if (connection.wait) done(later);
      await outbox.command(path, body, what);
      chat.reload();
      return true;
    } catch (error) {
      done(plain(error));
      return false;
    }
  };
  const messages = chat.data?.messages ?? [];
  return {
    error: chat.error,
    loading: !chat.data && !chat.error,
    reload: chat.reload,
    messages,
    drawings: chat.data?.drawings ?? [],
    points,
    point: (part: ScreenPart) =>
      setPoints((all) =>
        all.some((one) => samePart(one, part)) ? all : [...all, part],
      ),
    unpoint: (part?: ScreenPart) =>
      setPoints((all) =>
        part ? all.filter((one) => !samePart(one, part)) : [],
      ),
    ask: (text: string, about: ScreenPart[]) =>
      send(
        "/commands/ask-designer",
        { ideaId, text, ...(about.length && { pointsAt: about }) },
        "The message to the Designer",
      ),
    stop: ({ id }: Message) => send(`/messages/${id}/stop`, {}, "Stopping"),
    again: ({ id }: Message) =>
      send(`/messages/${id}/again`, {}, "Trying again"),
    undo: ({ id }: Drawing) =>
      send("/commands/undo-drawing", { drawingId: id }, "Taking a change back"),
    /** The Designer works on this state now, or will next. */
    drawing: (screenId: string, state: string) =>
      messages.some(
        (one) =>
          isBusy(one) &&
          one.pointsAt?.some(
            (part) => part.screenId === screenId && part.fileState === state,
          ),
      ),
  };
}

export type Designer = ReturnType<typeof useDesigner>;
