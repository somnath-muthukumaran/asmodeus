import {
  type ClipboardEvent,
  type DragEvent,
  type KeyboardEvent,
  type ReactNode,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Button } from "../../button/Button.tsx";
import { IconButton } from "../../button/IconButton.tsx";
import { Chip } from "../../chip/Chip.tsx";
import { cx } from "../../cx.ts";
import { Spinner } from "../../feedback/Spinner.tsx";
import hidden from "../../visually-hidden.module.css";
import styles from "./MessageBox.module.css";

export type Attachment = {
  id: string;
  name: string;
  state?: "uploading" | "failed";
};

export type MessageBoxProps = {
  /** Read out for the text field. */
  label: string;
  placeholder?: string;
  value: string;
  onValueChange: (value: string) => void;
  onSend: () => void;
  onStop?: () => void;
  /** An answer is being made. Send gives way to Stop. */
  busy?: boolean;
  offline?: boolean;
  offlineText?: string;
  error?: string;
  attachments?: Attachment[];
  /** Files from the button, from pasting or from dropping. */
  onFiles?: (files: File[]) => void;
  onRemove?: (id: string) => void;
  /** Where the message goes, for example a Chip. */
  place?: ReactNode;
  /** The button for options. */
  options?: ReactNode;
  sendLabel?: string;
  stopLabel?: string;
  attachLabel?: string;
  removeLabel?: (name: string) => string;
  uploadingWord?: string;
  failedWord?: string;
};

export function MessageBox({
  label,
  placeholder,
  value,
  onValueChange,
  onSend,
  onStop,
  busy = false,
  offline = false,
  offlineText = "No connection. Your text is kept, and sending waits.",
  error,
  attachments = [],
  onFiles,
  onRemove,
  place,
  options,
  sendLabel = "Send",
  stopLabel = "Stop",
  attachLabel = "Attach",
  removeLabel = (name) => `Remove ${name}`,
  uploadingWord = "Uploading",
  failedWord = "Upload failed",
}: MessageBoxProps) {
  const text = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const canSend =
    !busy &&
    !offline &&
    (value.trim() !== "" || attachments.length > 0) &&
    !attachments.some((file) => file.state === "uploading");

  // Grows with its text. The stylesheet says how far.
  useLayoutEffect(() => {
    const field = text.current;
    if (!field) return;
    field.style.height = "auto";
    field.style.height = `${field.scrollHeight}px`;
  }, [value]);

  const back = () => text.current?.focus();
  const send = () => {
    if (!canSend) return;
    onSend();
    back();
  };
  const take = (files: FileList | undefined) => {
    if (files?.length) onFiles?.(Array.from(files));
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Enter" || event.shiftKey) return;
    // While an input method composes, Enter belongs to it. WebKit reports the
    // Enter that ends a composition only by its key code.
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    send();
  };
  const onPaste = (event: ClipboardEvent) => {
    if (!onFiles || !event.clipboardData.files.length) return;
    event.preventDefault();
    take(event.clipboardData.files);
  };
  const onDrag = (event: DragEvent) => {
    if (!onFiles || !event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    setOver(true);
  };

  return (
    <div className={styles.wrap}>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: dropping is one of three ways to add a file */}
      <div
        className={cx(styles.box, over && styles.over)}
        onDragEnter={onDrag}
        onDragOver={onDrag}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node)) {
            setOver(false);
          }
        }}
        onDrop={(event) => {
          setOver(false);
          if (!onFiles || !event.dataTransfer.files.length) return;
          event.preventDefault();
          take(event.dataTransfer.files);
        }}
      >
        {attachments.length > 0 && (
          <ul className={styles.files}>
            {attachments.map((file) => (
              <li
                key={file.id}
                className={cx(styles.file, file.state && styles[file.state])}
              >
                <Chip
                  {...(onRemove && {
                    onRemove: () => {
                      onRemove(file.id);
                      back();
                    },
                    removeLabel: removeLabel(file.name),
                  })}
                >
                  {file.state === "uploading" && <Spinner />}
                  <span className={styles.name} title={file.name}>
                    {file.name}
                  </span>
                  {file.state && (
                    <span className={styles.word}>
                      {file.state === "failed" ? failedWord : uploadingWord}
                    </span>
                  )}
                </Chip>
              </li>
            ))}
          </ul>
        )}
        <textarea
          ref={text}
          className={styles.text}
          rows={1}
          aria-label={label}
          placeholder={placeholder}
          value={value}
          onChange={(event) => onValueChange(event.target.value)}
          onKeyDown={onKeyDown}
          onPaste={onPaste}
        />
        <div className={styles.bar}>
          {onFiles && (
            <>
              <input
                ref={picker}
                type="file"
                multiple
                tabIndex={-1}
                aria-hidden="true"
                className={hidden.hidden}
                onChange={(event) => {
                  take(event.target.files ?? undefined);
                  // The same file can be chosen again.
                  event.target.value = "";
                  back();
                }}
              />
              <IconButton
                icon="plus"
                label={attachLabel}
                onClick={() => picker.current?.click()}
              />
            </>
          )}
          {place}
          {options}
          <span className={styles.send}>
            {busy && onStop ? (
              <Button
                onClick={() => {
                  onStop();
                  back();
                }}
              >
                {stopLabel}
              </Button>
            ) : (
              <Button variant="main" disabled={!canSend} onClick={send}>
                {sendLabel}
              </Button>
            )}
          </span>
        </div>
      </div>
      <p role="status" className={styles.offline}>
        {offline && offlineText}
      </p>
      {error && (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      )}
    </div>
  );
}
