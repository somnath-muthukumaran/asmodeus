// Asks an agent about instructions and shows what it says. Nothing is saved
// and nothing runs: the answer is a text.
import type { AboutInstructions, Message } from "@asmodeus/contracts";
import { Button, Spinner, TextArea } from "@asmodeus/ui";
import { type ReactNode, useState } from "react";
import { useLoaded, useSession } from "../../../lib/session.ts";
import { useRun } from "../../home/useRun.ts";
import styles from "../agents/AiTeam.module.css";

export function Ask({
  appId,
  about,
  tries,
  label,
  placeholder,
  send,
  children,
}: {
  appId: string;
  about: Pick<AboutInstructions, "key" | "instructions">;
  tries: boolean;
  label: string;
  placeholder: string;
  send: string;
  /** Shows the answer. `close` takes it away. */
  children: (answer: string, close: () => void) => ReactNode;
}) {
  const { api, connection } = useSession();
  const { busy, refused, run } = useRun();
  const [text, setText] = useState("");
  const [asked, setAsked] = useState<Message>();
  const ask = () =>
    run(async () => {
      setAsked(
        await api.request<Message>(`/apps/${appId}/ai-team/words`, {
          method: "POST",
          body: { ...about, text: text.trim(), tries },
        }),
      );
    });
  return (
    <div className={styles.ask}>
      <TextArea
        label={label}
        rows={2}
        maxLength={2000}
        placeholder={placeholder}
        value={text}
        onChange={(event) => setText(event.target.value)}
      />
      <div className={styles.buttons}>
        <Button
          busy={busy}
          disabled={
            !text.trim() || !about.instructions.trim() || !!connection.wait
          }
          onClick={ask}
        >
          {send}
        </Button>
        {connection.wait && (
          <span className={styles.note}>{connection.wait}</span>
        )}
      </div>
      {refused && (
        <p className={styles.refused} role="alert">
          {refused}
        </p>
      )}
      {asked && (
        <Answer
          key={asked.id}
          asked={asked}
          onClose={() => setAsked(undefined)}
        >
          {children}
        </Answer>
      )}
    </div>
  );
}

function Answer({
  asked,
  onClose,
  children,
}: {
  asked: Message;
  onClose: () => void;
  children: (answer: string, close: () => void) => ReactNode;
}) {
  const { api } = useSession();
  const { run } = useRun();
  const messages = useLoaded<Message[]>(`/chats/${asked.chatId}/messages`, [
    "chat",
    "message",
  ]);
  const now = messages.data?.find((one) => one.id === asked.id) ?? asked;
  const answer = messages.data?.find((one) => one.answersId === asked.id);
  if (answer) return children(answer.text, onClose);
  if (now.step === "failed") {
    return (
      <p className={styles.refused} role="alert">
        {now.noAnswerBecause ?? "The agent stopped before it answered."}
      </p>
    );
  }
  if (messages.error) {
    return (
      <p className={styles.refused} role="alert">
        {messages.error}
      </p>
    );
  }
  return (
    <div className={styles.buttons} role="status">
      <Spinner />
      <span>
        {now.step === "waiting"
          ? "Waiting for an agent"
          : "An agent is writing"}
      </span>
      <Button
        onClick={() => {
          onClose();
          run(() =>
            api.request(`/messages/${asked.id}/stop`, { method: "POST" }),
          );
        }}
      >
        Stop
      </Button>
    </div>
  );
}
