// The files of a new ticket, and the buttons that add them.
import { Button, Progress } from "@asmodeus/ui";
import { useRef } from "react";
import type { Kept } from "../../../files/useKept.ts";
import styles from "./NewTicket.module.css";

export function Attached({ kept, offline }: { kept: Kept; offline: boolean }) {
  const pictures = useRef<HTMLInputElement>(null);
  const any = useRef<HTMLInputElement>(null);
  const add = useRef<HTMLButtonElement>(null);
  const picker = (ref: typeof any, label: string, accept?: string) => (
    <input
      ref={ref}
      type="file"
      multiple
      {...(accept && { accept })}
      tabIndex={-1}
      aria-label={label}
      className={styles.hidden}
      onChange={(event) => {
        const chosen = Array.from(event.target.files ?? []);
        if (chosen.length) kept.onFiles(chosen);
        // The same file can be chosen again.
        event.target.value = "";
      }}
    />
  );

  return (
    <div className={styles.files}>
      {kept.files.length > 0 && (
        <ul className={styles.list} aria-label="Files">
          {kept.files.map((file) => (
            <li key={file.id}>
              <span className={styles.name}>{file.name}</span>
              {file.progress !== undefined && (
                <Progress
                  label="Uploading…"
                  value={file.progress}
                  valueText={`${Math.round(file.progress)} %`}
                />
              )}
              {file.error && (
                <span role="alert" className={styles.error}>
                  {file.error}
                </span>
              )}
              {file.retry && (
                <Button
                  disabled={offline}
                  aria-label={`Try again: ${file.name}`}
                  onClick={() => kept.onRetry(file.id)}
                >
                  Try again
                </Button>
              )}
              <Button
                variant="quiet"
                aria-label={`${file.progress === undefined ? "Remove" : "Stop"} ${file.name}`}
                onClick={() => {
                  kept.onRemove(file.id);
                  add.current?.focus();
                }}
              >
                {file.progress === undefined ? "Remove" : "Stop"}
              </Button>
            </li>
          ))}
        </ul>
      )}
      <div className={styles.row}>
        {picker(pictures, "Choose screenshots", "image/*")}
        {picker(any, "Choose files")}
        <Button disabled={offline} onClick={() => pictures.current?.click()}>
          Add a screenshot
        </Button>
        <Button
          ref={add}
          disabled={offline}
          onClick={() => any.current?.click()}
        >
          Add a file
        </Button>
        <span className={styles.note}>Up to 25 MB each</span>
      </div>
      {offline && (
        <p role="status" className={styles.note}>
          Files can be added when the connection is back.
        </p>
      )}
    </div>
  );
}
