import { useRef } from "react";

/**
 * Gives the focus back to what had it when a dialog opened, also when the
 * dialog has no trigger of its own. An entry of a menu is gone by then, so the
 * button of its menu stands in for it.
 */
export function useReturnFocus() {
  const opener = useRef<HTMLElement | null>(null);
  return {
    onOpenAutoFocus: () => {
      const active = document.activeElement as HTMLElement | null;
      const menu = active?.closest('[role="menu"]');
      const button = menu?.getAttribute("aria-labelledby");
      opener.current = button ? document.getElementById(button) : active;
    },
    onCloseAutoFocus: (event: Event) => {
      const target = opener.current;
      // A pointer press does not focus a button everywhere; leave it to Radix.
      if (!target?.isConnected || target === document.body) return;
      event.preventDefault();
      target.focus();
    },
  };
}
