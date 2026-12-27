// The one question and the one message of the app.
import { ConfirmDialog, Toast } from "@asmodeus/ui";
import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError } from "../app/api.ts";
import type { Parts, Question } from "./context.ts";

/** A sentence for a person, never the inside of an error. */
export const plain = (error: unknown) => {
  if (error instanceof ApiError) return error.message;
  // What `fetch` says without an answer.
  return error instanceof TypeError ||
    (error instanceof DOMException && error.name === "TimeoutError")
    ? "The server does not answer."
    : "That did not work.";
};

type Asked = {
  id: number;
  question: Question;
  open: boolean;
  busy: boolean;
  error?: string | undefined;
};
type Message = {
  id: number;
  text: string;
  undo?: Parameters<Parts["done"]>[1];
};

let made = 0;

/**
 * Leaving the page (`path`) takes the question away with it. So does a break of
 * the connection (`away`), once the person has said yes.
 */
export function useAsking(path: string, away = false) {
  const [asked, setAsked] = useState<Asked>();
  const [message, setMessage] = useState<Message>();
  /** The question that is open, and the one that is being done. */
  const current = useRef(0);
  const running = useRef(0);
  const undone = useRef(0);

  const done = useCallback<Parts["done"]>((text, undo) => {
    setMessage({ id: ++made, text, ...(undo && { undo }) });
  }, []);
  const ask = useCallback<Parts["ask"]>((question) => {
    current.current = ++made;
    setAsked({ id: made, question, open: true, busy: false });
  }, []);
  const close = useCallback(() => {
    current.current = 0;
    setAsked((now) => now && { ...now, open: false });
  }, []);

  const at = useRef(path);
  useEffect(() => {
    if (at.current === path) return;
    at.current = path;
    close();
  }, [path, close]);

  useEffect(() => {
    if (!away || !running.current || running.current !== current.current) {
      return;
    }
    close();
    done("This is sent as soon as the connection is back.");
  }, [away, close, done]);

  const confirm = async () => {
    const id = current.current;
    // A second press finds the first one still under way.
    if (!asked || asked.id !== id || running.current === id) return;
    running.current = id;
    const set = (part: Partial<Asked>) =>
      setAsked((now) => (now?.id === id ? { ...now, ...part } : now));
    set({ busy: true, error: undefined });
    try {
      await asked.question.run();
      running.current = 0;
      if (current.current === id) close();
    } catch (error) {
      running.current = 0;
      // The person left: the dialog is gone, so the message says it.
      if (current.current === id) set({ busy: false, error: plain(error) });
      else done(plain(error));
    }
  };

  const takeBack = async ({ id, undo }: Message) => {
    if (!undo || undone.current === id) return;
    undone.current = id;
    setMessage(undefined);
    try {
      await Promise.resolve();
      await undo();
    } catch (error) {
      done(`Undo did not work. ${plain(error)}`);
    }
  };

  const element = (
    <>
      {asked && (
        <ConfirmDialog
          open={asked.open}
          stays
          busy={asked.busy}
          error={asked.error}
          title={asked.question.title}
          description={asked.question.text}
          confirmLabel={asked.question.confirmLabel}
          {...(asked.question.danger && { danger: true })}
          onOpenChange={(open) => {
            if (!open) close();
          }}
          onConfirm={() => void confirm()}
        />
      )}
      {/* A new message starts anew, also with the same words. */}
      <Toast
        key={message?.id ?? 0}
        message={message?.text}
        duration={message?.undo ? 10_000 : 5000}
        {...(message?.undo && { onUndo: () => void takeBack(message) })}
        onClose={() =>
          setMessage((now) => (now?.id === message?.id ? undefined : now))
        }
      />
    </>
  );

  return { ask, done, element };
}
