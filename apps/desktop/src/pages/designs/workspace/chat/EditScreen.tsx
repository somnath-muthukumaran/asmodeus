// The chosen state of a screen, with its texts to point at and to change. What
// the last change has brought is marked.
import type {
  ChangedText,
  Screen,
  ScreenFile,
  ScreenFileState,
} from "@asmodeus/contracts";
import { Button, PageState, type ScreenText, ScreenTexts } from "@asmodeus/ui";
import { useCallback, useEffect, useState } from "react";
import { useSession } from "../../../../lib/session.ts";
import { useParts } from "../../../../parts/context.ts";
import type { Say } from "../Viewer.tsx";
import type { Designer } from "./useDesigner.ts";

export function EditScreen({
  screen,
  state,
  file,
  changed,
  height,
  designer,
  mayChange,
  say,
}: {
  screen: Screen;
  state: ScreenFileState;
  file: ScreenFile;
  changed: ChangedText[];
  height: number;
  designer: Designer | undefined;
  mayChange: boolean;
  say: Say;
}) {
  const { ask } = useParts();
  const { api, connection } = useSession();
  const [html, setHtml] = useState<string>();
  const [failed, setFailed] = useState(false);
  const [chosen, setChosen] = useState<ScreenText>();
  const [busy, setBusy] = useState(false);
  const address = file.address && api.at(file.address);

  const load = useCallback(async () => {
    setFailed(false);
    try {
      const answer = await fetch(address ?? "");
      if (!answer.ok) throw new Error("not there");
      return await answer.text();
    } catch {
      return undefined;
    }
  }, [address]);
  const [turn, setTurn] = useState(0);
  // Another turn asks again.
  useEffect(() => {
    let over = false;
    void load().then((text) => {
      if (over) return;
      setHtml(text);
      setFailed(text === undefined);
      setChosen(undefined);
    });
    return () => {
      over = true;
    };
  }, [load, turn]);

  const change = async (text: ScreenText, after: string) => {
    setBusy(true);
    await say(
      "change-screen-text",
      {
        screenId: screen.id,
        fileState: state,
        fingerprint: file.fingerprint,
        before: text.text,
        nth: text.nth,
        after,
      },
      "The text on a screen",
    );
    setBusy(false);
  };
  // A yes is for what stood there.
  const locked = screen.state === "signed" && !screen.later?.includes(state);

  if (failed)
    return (
      <PageState
        kind="error"
        text="This file could not be opened."
        action={<Button onClick={() => setTurn(turn + 1)}>Try again</Button>}
      />
    );
  if (html === undefined) return <PageState kind="loading" />;
  return (
    <ScreenTexts
      label={`Texts of ${screen.name}`}
      html={html}
      height={height}
      changed={changed}
      busy={busy || !!connection.wait}
      {...(mayChange && {
        chosen,
        onChoose: setChosen,
        onChange: (text: ScreenText, after: string) => {
          if (!locked) return void change(text, after);
          ask({
            title: `Change ${screen.name}?`,
            text: `Version ${screen.version} stays signed in the history. The next one needs a new yes.`,
            confirmLabel: "Start the next version",
            run: () => void change(text, after),
          });
        },
      })}
      {...(mayChange &&
        designer && {
          pointLabel: "Ask the Designer about it",
          onPoint: ({ text }: ScreenText) => {
            designer.point({
              screenId: screen.id,
              fileState: state,
              text: text.slice(0, 300),
            });
            document
              .querySelector<HTMLElement>("[data-designer] textarea")
              ?.focus();
          },
        })}
    />
  );
}
