// What an opened app exchanges with services while a person tries it: the emails
// it wanted to send, and the messages of a payment service, played from records.
import type { CaughtEmail, PaymentMessages } from "@asmodeus/contracts";
import { Button, TextField, visible } from "@asmodeus/ui";
import { useState } from "react";
import styles from "./OpenIt.module.css";

export function Emails({ emails }: { emails: CaughtEmail[] }) {
  return (
    <section className={styles.part} aria-label="Emails">
      <p>
        <strong>Emails</strong>
      </p>
      <p className={styles.quiet}>
        The app wanted to send these. Nobody got them.
      </p>
      {emails.map((one) => (
        <details key={one.id}>
          <summary>
            {visible(one.subject || "No subject")} · for{" "}
            {visible(one.sentTo.join(", "))}
          </summary>
          <pre className={styles.lines}>{visible(one.text)}</pre>
        </details>
      ))}
    </section>
  );
}

const took = (last: NonNullable<PaymentMessages["last"]>, name: string) => {
  if (last.reason) return `“${name}” did not arrive. ${last.reason}`;
  const { code = 0 } = last;
  return code >= 200 && code < 300
    ? `The app took “${name}”.`
    : `The app did not take “${name}”. It answered with ${code}.`;
};

export function Messages({
  messages,
  disabled,
  onPlay,
}: {
  messages: PaymentMessages;
  disabled: boolean;
  onPlay: (sample: string, path: string) => void;
}) {
  const [path, setPath] = useState(messages.path);
  const { last, samples } = messages;
  const name = samples.find(({ key }) => key === last?.sample)?.name;
  return (
    <section
      className={styles.part}
      aria-label="Messages of the payment service"
    >
      <p>
        <strong>Messages of the payment service</strong>
      </p>
      <p className={styles.quiet}>
        The service cannot reach an app on this computer. Send what it would
        send. No money moves.
      </p>
      <TextField
        label="Where the app takes them"
        spellCheck={false}
        value={path}
        onChange={(event) => setPath(event.target.value)}
      />
      <div className={styles.row}>
        {samples.map((one) => (
          <Button
            key={one.key}
            disabled={disabled}
            onClick={() => onPlay(one.key, path)}
          >
            {visible(one.name)}
          </Button>
        ))}
      </div>
      <p role="status">{last && name && visible(took(last, name))}</p>
    </section>
  );
}
