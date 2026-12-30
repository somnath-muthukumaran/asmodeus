import { Popover } from "radix-ui";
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
import { Icon } from "../../icon/Icon.tsx";
import hidden from "../../visually-hidden.module.css";
import { AddLink } from "./Files.tsx";
import styles from "./MessageBox.module.css";

export type Attachment = {
  id: string;
  name: string;
  state?: "uploading" | "failed";
  /** Why it failed, in place of the usual word. */
  error?: string;
  /** It can be sent again. */
  retry?: boolean;
};

export type MessageBoxProps = {
  /** Read out for the text field. */
  label: string;
  placeholder?: string;
  value: string;
  onValueChange: (value: string) => void;
  onSend: () => void;
  onStop?: () => void;
  /**
   * Nothing can be sent now. With `onStop` alone something works, and a message
   * can still go to it: Stop stands there until something is written.
   */
  busy?: boolean;
  /** What is being done, above the box while it is busy. */
  busyText?: string;
  /** Shift+Tab in the text, for example to change the mode. */
  onShiftTab?: () => void;
  /** Read out when it changes, for example the new mode. */
  said?: string;
  offline?: boolean;
  offlineText?: string;
  error?: string;
  attachments?: Attachment[];
  /** Files from the button, from pasting or from dropping. */
  onFiles?: (files: File[]) => void;
  /** Resolves with what is wrong with the link, or with nothing. */
  onLink?: (link: string) => Promise<string | undefined>;
  onRemove?: (id: string) => void;
  onRetry?: (id: string) => void;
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
  busyText,
  onShiftTab,
  said,
  offline = false,
  offlineText = "No connection. Your text is kept, and sending waits.",
  error,
  attachments = [],
  onFiles,
  onLink,
  onRemove,
  onRetry,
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
  const [attaching, setAttaching] = useState(false);
  const canSend =
    !busy &&
    !offline &&
    (value.trim() !== "" || attachments.length > 0) &&
    !attachments.some((file) => file.state);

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
    if (event.key === "Tab" && event.shiftKey && onShiftTab) {
      event.preventDefault();
      onShiftTab();
      return;
    }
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
      {busyText !== undefined && (
        <p role="status" className={styles.busy}>
          {busy && busyText && (
            <>
              <Spinner />
              {busyText}
            </>
          )}
        </p>
      )}
      {onShiftTab && (
        <span role="status" className={hidden.hidden}>
          {said}
        </span>
      )}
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
                      {file.state === "failed"
                        ? (file.error ?? failedWord)
                        : uploadingWord}
                    </span>
                  )}
                  {file.retry && onRetry && (
                    <button
                      type="button"
                      className={styles.retry}
                      aria-label={`Try again: ${file.name}`}
                      disabled={offline}
                      onClick={() => onRetry(file.id)}
                    >
                      Try again
                    </button>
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
              {onLink ? (
                <Popover.Root open={attaching} onOpenChange={setAttaching}>
                  <Popover.Trigger asChild>
                    <IconButton icon="plus" label={attachLabel} />
                  </Popover.Trigger>
                  <Popover.Portal>
                    <Popover.Content
                      className={styles.attach}
                      aria-label={attachLabel}
                      align="start"
                      sideOffset={6}
                      collisionPadding={8}
                    >
                      <Button
                        onClick={() => {
                          setAttaching(false);
                          picker.current?.click();
                        }}
                      >
                        <Icon name="upload" />
                        File or screenshot
                      </Button>
                      <AddLink
                        onLink={onLink}
                        disabled={offline}
                        onAdded={() => setAttaching(false)}
                      />
                      <p className={styles.hint}>
                        You can also drop files on the box or paste a
                        screenshot.
                      </p>
                    </Popover.Content>
                  </Popover.Portal>
                </Popover.Root>
              ) : (
                <IconButton
                  icon="plus"
                  label={attachLabel}
                  onClick={() => picker.current?.click()}
                />
              )}
            </>
          )}
          {place}
          {options}
          <span className={styles.send}>
            {onStop && (busy || (!value.trim() && !attachments.length)) ? (
              <IconButton
                icon="stop"
                label={stopLabel}
                title={stopLabel}
                className={styles.stop}
                onClick={() => {
                  onStop();
                  back();
                }}
              />
            ) : (
              <IconButton
                icon="send"
                label={sendLabel}
                title={sendLabel}
                className={styles.go}
                disabled={!canSend}
                onClick={send}
              />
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
