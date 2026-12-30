import { useRef } from "react";

/**
 * The button that was pressed last. WebKit does not focus a button that is
 * pressed with the mouse, so the focus alone does not say what opened a dialog.
 */
let pressed: Element | null = null;
if (globalThis.document) {
  document.addEventListener(
    "click",
    ({ target }) => {
      pressed = (target as Element).closest("button, a[href], summary");
    },
    true,
  );
  // What is opened by a key was not opened by the last press.
  document.addEventListener(
    "keydown",
    () => {
      pressed = null;
    },
    true,
  );
}

/**
 * Gives the focus back to what opened a dialog, also when the dialog has no
 * trigger of its own. An entry of a menu is gone by then, so the button of its
 * menu stands in for it.
 */
export function useReturnFocus() {
  const opener = useRef<HTMLElement | null>(null);
  return {
    onOpenAutoFocus: () => {
      let active = document.activeElement as HTMLElement | null;
      // The press left the focus on the page, or on something around the button.
      if (pressed?.isConnected && (!active || active.contains(pressed))) {
        active = pressed as HTMLElement;
      }
      const menu = active?.closest('[role="menu"]');
      const button = menu?.getAttribute("aria-labelledby");
      opener.current = button ? document.getElementById(button) : active;
    },
    onCloseAutoFocus: (event: Event) => {
      const target = opener.current;
      if (!target?.isConnected || target === document.body) return;
      event.preventDefault();
      target.focus();
    },
  };
}
