import { useState } from "react";
import { Button } from "../../button/Button.tsx";
import { ConfirmDialog } from "../../dialog/ConfirmDialog.tsx";
import { TextArea } from "../../field/TextArea.tsx";
import { Written } from "../read/Written.tsx";
import styles from "./document.module.css";

/** Somebody else saved while this person was writing. */
export type SavedFirst = { text: string; who?: string };

export type DocumentEditorProps = {
  label: string;
  /** The text as it is saved. */
  text: string;
  /** What was typed earlier and not saved. */
  defaultDraft?: string;
  /** Called with each change, so that the page can keep it. */
  onDraftChange?: (draft: string) => void;
  /**
   * Saves. Fails when it did not work, and gives the other text when somebody
   * was first. `over` is what the person saw and wants to replace.
   */
  onSave: (text: string, over?: SavedFirst) => Promise<SavedFirst | undefined>;
  /** Saved, or left without saving. */
  onClose: () => void;
};

/** Changes a document as Markdown. What was typed stays until it is saved. */
export function DocumentEditor({
  label,
  text,
  defaultDraft = text,
  onDraftChange,
  onSave,
  onClose,
}: DocumentEditorProps) {
  const [draft, setDraft] = useState(defaultDraft);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const [first, setFirst] = useState<SavedFirst>();
  const [leaving, setLeaving] = useState(false);

  const change = (value: string) => {
    setDraft(value);
    onDraftChange?.(value);
  };
  const save = async (over?: SavedFirst) => {
    setSaving(true);
    setFailed(false);
    try {
      const other = await onSave(draft, over);
      setFirst(other);
      if (!other) onClose();
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  };
  const leave = () => {
    if (draft === (first?.text ?? text)) onClose();
    else setLeaving(true);
  };

  return (
    <div className={styles.editor}>
      <TextArea
        label={label}
        rows={16}
        value={draft}
        readOnly={saving}
        onChange={(event) => change(event.target.value)}
      />
      {failed && (
        <p role="alert" className={styles.problem}>
          This was not saved. Your text is still here. Try again.
        </p>
      )}
      {first && (
        <section className={styles.both} aria-label="Two versions">
          <p role="alert" className={styles.problem}>
            {first.who ?? "Somebody else"} saved another version first. Nothing
            of yours is lost.
          </p>
          <div className={styles.versions}>
            <section aria-label="The saved version">
              <h3 className={styles.title}>The saved version</h3>
              <Written text={first.text} />
            </section>
            <section aria-label="Your version">
              <h3 className={styles.title}>Your version</h3>
              <Written text={draft} since={first.text} />
            </section>
          </div>
        </section>
      )}
      <div className={styles.answers}>
        <Button
          variant="main"
          busy={saving}
          disabled={!draft.trim()}
          onClick={() => void save(first)}
        >
          {first ? "Save my version" : failed ? "Try again" : "Save"}
        </Button>
        <Button disabled={saving} onClick={leave}>
          {first ? "Keep the saved version" : "Cancel"}
        </Button>
      </div>
      <ConfirmDialog
        open={leaving}
        onOpenChange={setLeaving}
        title="Leave without saving?"
        description="What you typed is deleted."
        confirmLabel="Delete my text"
        danger
        onConfirm={() => {
          onDraftChange?.(text);
          onClose();
        }}
      />
    </div>
  );
}
