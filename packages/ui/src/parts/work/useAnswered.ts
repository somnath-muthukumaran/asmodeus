import { useEffect, useRef, useState } from "react";

/**
 * Remembers which answer was pressed. When the answers then go away and take
 * the focus with them, it moves to the line that says what happened.
 */
export function useAnswered(open: boolean) {
  const [pressed, setPressed] = useState<string>();
  const status = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (open || pressed === undefined) return;
    setPressed(undefined);
    const active = document.activeElement;
    if (!active || active === document.body) status.current?.focus();
  }, [open, pressed]);
  return { pressed, setPressed, status };
}
