// Requirements that somebody wrote already. The agent checks them and names
// what is missing. It does not write them again.
import type { Idea } from "@asmodeus/contracts";
import { Button, TextArea } from "@asmodeus/ui";
import { useRef, useState } from "react";
import { useSession } from "../../../lib/session.ts";
import { useParts } from "../../../parts/context.ts";
import { FormDialog } from "../../../parts/FormDialog.tsx";
import { useRun } from "../../home/useRun.ts";
import styles from "./Requirements.module.css";

const most = 200_000;

export function Bring({
  idea,
  onClose,
  onDone,
}: {
  idea: Idea;
  onClose: () => void;
  onDone: () => void;
}) {
  const { done } = useParts();
  const { outbox, connection } = useSession();
  const { busy, refused, run } = useRun();
  const [text, setText] = useState("");
  const [wrong, setWrong] = useState<string>();
  const picker = useRef<HTMLInputElement>(null);
  const problem = wrong ?? refused;

  const read = async (file: File) => {
    if (file.size > most * 4) return setWrong("This file is too long.");
    const found = await file.text().catch(() => "");
    // A Word file or a PDF is not text.
    if (!found.trim() || found.includes("\u0000") || found.includes("\uFFFD")) {
      return setWrong(
        "This file is not plain text. Use Markdown, or paste the words.",
      );
    }
    setWrong(undefined);
    setText(found);
  };
  const send = () => {
    if (!text.trim()) return setWrong("Paste the text or choose a file.");
    if (text.length > most) return setWrong("This text is too long.");
    run(async () => {
      await outbox.command(
        "/commands/bring-document",
        { ideaId: idea.id, type: "requirements", content: text },
        `The requirements of ${idea.number}`,
      );
      done("Handed in. The agent checks them and names what is missing.");
      onDone();
      onClose();
    });
  };
  return (
    <FormDialog
      title="Bring your own requirements"
      description="The agent checks them and names what is missing. It does not write them again."
      lost={text.trim() ? "The text is not handed in yet." : undefined}
      onClose={onClose}
    >
      {(close) => (
        <form
          className={styles.bring}
          onSubmit={(event) => {
            event.preventDefault();
            send();
          }}
        >
          <TextArea
            label="Text"
            hint="Put what it must do under the heading “What it must do”, as a numbered list."
            rows={12}
            value={text}
            onChange={(event) => {
              setWrong(undefined);
              setText(event.target.value);
            }}
            {...(problem && { error: problem })}
          />
          <input
            ref={picker}
            type="file"
            accept=".md,.markdown,.txt,text/*"
            tabIndex={-1}
            aria-label="Choose a file"
            hidden
            onChange={(event) => {
              const [file] = event.target.files ?? [];
              if (file) void read(file);
              // The same file can be chosen again.
              event.target.value = "";
            }}
          />
          <span className={styles.line}>
            <Button onClick={() => picker.current?.click()}>
              Choose a file
            </Button>
            <span className={styles.end}>
              <Button onClick={close}>Cancel</Button>
              <Button
                type="submit"
                variant="main"
                busy={busy}
                disabled={!!connection.wait}
              >
                Hand it in
              </Button>
            </span>
          </span>
        </form>
      )}
    </FormDialog>
  );
}
