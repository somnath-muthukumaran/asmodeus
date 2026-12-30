// How far the answer to a message of a person is.
import type { Message as Said } from "@asmodeus/contracts";
import { Message } from "@asmodeus/ui";
import { useEffect, useRef } from "react";
import { useSession } from "../../lib/session.ts";
import { useParts } from "../../parts/context.ts";
import {
  sayYesFirst,
  useFirstWork,
} from "../../parts/first-work/FirstWork.tsx";
import styles from "./Home.module.css";
import { later, useRun } from "./useRun.ts";

export function Reading({
  message,
  appId,
  own,
  reload,
}: {
  message: Said;
  /** Of the chat, when it is about an app. */
  appId?: string | undefined;
  /** Only the person who wrote it can stop it or try again. */
  own: boolean;
  reload: () => void;
}) {
  const { go } = useParts();
  const { outbox } = useSession();
  const { refused, waits, run } = useRun();
  const first = useFirstWork();
  const box = useRef<HTMLDivElement>(null);
  const pressed = useRef(false);
  const { step, noAnswerBecause: because = "" } = message;

  // The button that was pressed is gone. The focus stays here.
  useEffect(() => {
    if (!step || !pressed.current) return;
    pressed.current = false;
    const active = document.activeElement;
    if (!active || active === document.body) box.current?.focus();
  }, [step]);

  if (!step || step === "done") return null;

  const press = (what: "stop" | "again") => {
    pressed.current = true;
    run(async () => {
      await outbox.command(
        `/messages/${message.id}/${what}`,
        {},
        what === "stop" ? "Stopping" : "Trying again",
      );
      reload();
    });
  };
  const again = { label: "Try again", onSelect: () => press("again") };
  const settings = {
    label: "Open Settings",
    onSelect: () => go("/settings/your-providers"),
  };

  const look = {
    label: "See what will work",
    onSelect: () =>
      void first.ready(appId, { show: true }).then((yes) => {
        if (yes) press("again");
      }),
  };
  const actions = () => {
    if (!own) return [];
    if (because === sayYesFirst && appId) return [look];
    return because.includes("Settings") ? [settings] : [];
  };

  return (
    <div ref={box} tabIndex={-1} className={styles.under}>
      {step === "stopped" ? (
        <Message from="app" name="Asmodeus" actions={own ? [again] : []}>
          Stopped. Nothing was started.
        </Message>
      ) : step === "failed" ? (
        <Message
          from="app"
          name="Asmodeus"
          state="failed"
          failedWord={because}
          actions={actions()}
          {...(own && { onRetry: () => press("again") })}
        />
      ) : (
        <Message
          from="app"
          name="Asmodeus"
          state="writing"
          writingWord={
            message.asks
              ? "Asmodeus is looking for the answer"
              : "Asmodeus is reading your message"
          }
          actions={
            own ? [{ label: "Stop", onSelect: () => press("stop") }] : []
          }
        />
      )}
      {waits && (
        <p role="status" className={styles.note}>
          {later}
        </p>
      )}
      {refused && (
        <p role="alert" className={styles.refused}>
          {refused}
        </p>
      )}
      {first.dialog}
    </div>
  );
}
