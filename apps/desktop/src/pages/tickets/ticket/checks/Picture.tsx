// A picture that the tests made. It is read with the sign in of the app, and
// drawn only when its first bytes are those of a picture.
import type { TestPicture } from "@asmodeus/contracts";
import { visible } from "@asmodeus/ui";
import { useCallback, useEffect, useState } from "react";
import { useSession } from "../../../../lib/session.ts";
import { plain } from "../../../../parts/asking.tsx";
import { FormDialog } from "../../../../parts/FormDialog.tsx";
import styles from "./Checks.module.css";

const starts = (bytes: Uint8Array, at: number, wanted: number[]) =>
  wanted.every((byte, i) => bytes[at + i] === byte);

/** PNG, JPEG or WebP, by what the file holds. */
export function pictureType(bytes: Uint8Array) {
  if (starts(bytes, 0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return "image/png";
  }
  if (starts(bytes, 0, [0xff, 0xd8, 0xff])) return "image/jpeg";
  // RIFF, the length, and WEBP.
  if (
    starts(bytes, 0, [0x52, 0x49, 0x46, 0x46]) &&
    starts(bytes, 8, [0x57, 0x45, 0x42, 0x50])
  ) {
    return "image/webp";
  }
  return undefined;
}

export function Picture({
  ticketId,
  picture,
  name,
}: {
  ticketId: string;
  picture: TestPicture;
  /** Read out in place of the picture. */
  name: string;
}) {
  const { api } = useSession();
  const [drawn, setDrawn] = useState<ImageBitmap>();
  const [failed, setFailed] = useState<string>();
  const [large, setLarge] = useState(false);
  const path = `/tickets/${ticketId}/checks/pictures/${encodeURIComponent(picture.id)}`;

  useEffect(() => {
    let gone = false;
    void (async () => {
      try {
        const file = await api.blob(path);
        const head = new Uint8Array(await file.slice(0, 12).arrayBuffer());
        const type = pictureType(head);
        if (!type) {
          if (!gone) setFailed("This file is not a picture.");
          return;
        }
        const bitmap = await createImageBitmap(new Blob([file], { type }));
        if (!gone) setDrawn(bitmap);
      } catch (reason) {
        if (!gone) setFailed(plain(reason));
      }
    })();
    return () => {
      gone = true;
    };
  }, [api, path]);

  // Drawn by hand, so that no address of the picture has to be allowed.
  const draw = useCallback(
    (canvas: HTMLCanvasElement | null) => {
      if (!canvas || !drawn) return;
      canvas.width = drawn.width;
      canvas.height = drawn.height;
      canvas.getContext("2d")?.drawImage(drawn, 0, 0);
    },
    [drawn],
  );

  if (failed) {
    return (
      <p className={styles.quiet}>
        {name}: {failed}
      </p>
    );
  }
  if (!drawn) return <p className={styles.quiet}>Loading the picture…</p>;
  return (
    <>
      <button
        type="button"
        className={styles.picture}
        aria-label={`Open larger: ${visible(name)}`}
        onClick={() => setLarge(true)}
      >
        <canvas ref={draw} role="img" aria-label={visible(name)} />
      </button>
      {large && (
        <FormDialog title={visible(name)} onClose={() => setLarge(false)}>
          {() => (
            // In its own size, and it scrolls when it is larger than the box.
            // biome-ignore lint/a11y/noNoninteractiveTabindex: scrolls with the keyboard
            <div className={styles.large} tabIndex={0}>
              <canvas ref={draw} role="img" aria-label={visible(name)} />
            </div>
          )}
        </FormDialog>
      )}
    </>
  );
}
