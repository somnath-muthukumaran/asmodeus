import { Toast as Radix } from "radix-ui";
import { useCallback } from "react";
import { IconButton } from "../button/IconButton.tsx";
import styles from "./Toast.module.css";

export type ToastProps = {
  /** What was done. Nothing is shown while it is empty. */
  message: string | undefined;
  onUndo?: () => void;
  onClose: () => void;
  /** Milliseconds. The time stops while it is hovered or has the focus. */
  duration?: number;
};

/**
 * Says how high the message is, so that the page and what lies over it can end
 * above it and no button is covered.
 */
const room = "--message-room";

/** One message at the bottom. F8 moves the focus to it. */
export function Toast({
  message,
  onUndo,
  onClose,
  duration = 10_000,
}: ToastProps) {
  const measured = useCallback((list: HTMLOListElement | null) => {
    if (!list || !globalThis.ResizeObserver) return;
    const { style } = document.documentElement;
    const seen = new ResizeObserver(() => {
      const { height } = list.getBoundingClientRect();
      if (height) style.setProperty(room, `${height}px`);
      else style.removeProperty(room);
    });
    seen.observe(list);
    return () => {
      seen.disconnect();
      style.removeProperty(room);
    };
  }, []);
  return (
    <Radix.Provider duration={duration} swipeDirection="down">
      {message && (
        <Radix.Root
          // A new message starts its own time.
          key={message}
          className={styles.toast}
          onOpenChange={(open) => {
            if (!open) onClose();
          }}
        >
          <Radix.Description className={styles.message}>
            {message}
          </Radix.Description>
          {onUndo && (
            <Radix.Action asChild altText="Undo the last step">
              <button type="button" className={styles.undo} onClick={onUndo}>
                Undo
              </button>
            </Radix.Action>
          )}
          <Radix.Close asChild>
            <IconButton icon="close" label="Dismiss" className={styles.close} />
          </Radix.Close>
        </Radix.Root>
      )}
      <Radix.Viewport ref={measured} className={styles.viewport} />
    </Radix.Provider>
  );
}
