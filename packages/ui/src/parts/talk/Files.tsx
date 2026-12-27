import { useId, useRef, useState } from "react";
import { Button } from "../../button/Button.tsx";
import { cx } from "../../cx.ts";
import { TextField } from "../../field/TextField.tsx";
import { Icon } from "../../icon/Icon.tsx";
import { Progress } from "../../progress/Progress.tsx";
import { Switch } from "../../switch/Switch.tsx";
import hidden from "../../visually-hidden.module.css";
import styles from "./Files.module.css";

export type AttachedFile = {
  id: string;
  name: string;
  kind: "file" | "link" | "item";
  /** Below the name, for example "PDF · 2.1 MB". */
  note?: string;
  /** Left out for one that is not kept, so that no agent can read it. */
  forAgent?: boolean;
  /** Percent. Set while it is on its way. */
  progress?: number;
  /** Why it did not arrive, or why the last change was not kept. */
  error?: string;
  /** It can be sent again. */
  retry?: boolean;
};

export type FilesProps = {
  files: AttachedFile[];
  /** Left out when the person may only look. */
  onFiles?: ((files: File[]) => void) | undefined;
  /** Resolves with what is wrong with the link, or with nothing. */
  onLink?: ((link: string) => Promise<string | undefined>) | undefined;
  onForAgent?: ((id: string, forAgent: boolean) => void) | undefined;
  /** Also stops one that is on its way. */
  onRemove?: ((id: string) => void) | undefined;
  onRetry?: ((id: string) => void) | undefined;
  /** No connection: says so and takes nothing new. */
  offline?: boolean;
};

export function Files({
  files,
  onFiles,
  onLink,
  onForAgent,
  onRemove,
  onRetry,
  offline = false,
}: FilesProps) {
  const picker = useRef<HTMLInputElement>(null);
  const choose = useRef<HTMLButtonElement>(null);
  const note = useId();
  const [over, setOver] = useState(false);
  const takes = !!onFiles && !offline;
  const take = (list: FileList | null) => {
    if (takes && list?.length) onFiles(Array.from(list));
  };
  const read = files.filter((file) => file.forAgent).length;

  return (
    <section
      className={styles.files}
      aria-label="Files"
      onPaste={(event) => {
        if (!takes || !event.clipboardData.files.length) return;
        event.preventDefault();
        take(event.clipboardData.files);
      }}
      onDragOver={(event) => {
        if (!onFiles || !event.dataTransfer.types.includes("Files")) return;
        // Also when it takes nothing now: the browser would open the file.
        event.preventDefault();
        setOver(takes);
      }}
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
              take(event.target.files);
              // The same file can be chosen again.
              event.target.value = "";
            }}
          />
          <button
            ref={choose}
            type="button"
            className={cx(styles.drop, over && styles.over)}
            disabled={offline}
            aria-describedby={note}
            onClick={() => picker.current?.click()}
          >
            <Icon name="upload" />
            <strong>Drop files here, or choose files</strong>
            <span id={note} className={styles.note}>
              PDF, images, documents, spreadsheets · up to 25 MB each
            </span>
          </button>
        </>
      )}
      {onLink && <AddLink onLink={onLink} disabled={offline} />}
      {(onFiles || onLink) && offline && (
        <p role="status" className={styles.note}>
          Files and links can be added when the connection is back.
        </p>
      )}
      {files.length > 0 && (
        <>
          <p className={styles.note}>
            {files.length === 1 ? "1 item" : `${files.length} items`} · {read}{" "}
            read by the agent
          </p>
          <ul className={styles.list}>
            {files.map((file) => (
              <li key={file.id} className={styles.file}>
                <span className={styles.icon}>
                  <Icon name={icons[file.kind]} />
                </span>
                <span className={styles.words}>
                  <span className={styles.name} title={file.name}>
                    {file.name}
                  </span>
                  {file.progress !== undefined ? (
                    <Progress
                      label="Uploading…"
                      value={file.progress}
                      valueText={`${Math.round(file.progress)} %`}
                    />
                  ) : (
                    file.note && (
                      <span className={styles.note}>{file.note}</span>
                    )
                  )}
                  {file.error && (
                    <span role="alert" className={styles.error}>
                      {file.error}
                    </span>
                  )}
                </span>
                {file.retry && onRetry && (
                  <Button
                    disabled={offline}
                    aria-label={`Try again: ${file.name}`}
                    onClick={() => onRetry(file.id)}
                  >
                    Try again
                  </Button>
                )}
                {file.forAgent !== undefined && (
                  <span
                    className={styles.agent}
                    title={
                      file.forAgent
                        ? "The agent reads this"
                        : "Kept for people only; agents skip it"
                    }
                  >
                    <span aria-hidden="true">Agent reads</span>
                    <Switch
                      label={`Agent reads ${file.name}`}
                      hideLabel
                      checked={file.forAgent}
                      readOnly={!onForAgent}
                      // Not while it is on its way: the choice goes with it.
                      disabled={offline || file.progress !== undefined}
                      onCheckedChange={(next) => onForAgent?.(file.id, next)}
                    />
                  </span>
                )}
                {onRemove && (
                  <Button
                    variant="quiet"
                    disabled={
                      offline && file.progress === undefined && !file.retry
                    }
                    aria-label={`${file.progress === undefined ? "Remove" : "Stop"} ${file.name}`}
                    onClick={() => {
                      onRemove(file.id);
                      choose.current?.focus();
                    }}
                  >
                    {file.progress === undefined ? "Remove" : "Stop"}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

const icons = { file: "knowledge", link: "link", item: "tickets" } as const;

/** A field for a web address or the number of an item. */
export function AddLink({
  onLink,
  disabled,
  onAdded,
}: {
  onLink: NonNullable<FilesProps["onLink"]>;
  disabled: boolean;
  onAdded?: () => void;
}) {
  const [link, setLink] = useState("");
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const add = async () => {
    if (busy || !link.trim()) return;
    setBusy(true);
    const wrong = await onLink(link.trim());
    setBusy(false);
    setError(wrong);
    if (wrong) return;
    setLink("");
    onAdded?.();
  };
  return (
    <div className={styles.link}>
      <TextField
        label="Link"
        hideLabel
        placeholder="Web address or ticket ID"
        value={link}
        error={error}
        disabled={disabled}
        onChange={(event) => {
          setLink(event.target.value);
          setError(undefined);
        }}
        onKeyDown={(event) => {
          if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
          // It may stand in the form of a page, which must not be sent by this.
          event.preventDefault();
          void add();
        }}
      />
      <Button
        disabled={disabled || busy || !link.trim()}
        onClick={() => void add()}
      >
        Add link
      </Button>
    </div>
  );
}
