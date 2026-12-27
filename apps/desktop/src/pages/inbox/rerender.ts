import { useEffect, useReducer } from "react";

/** Draws again while ages grow, and when the next answer takes effect. */
export function useRerender(at: number | undefined) {
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    const timer = setInterval(redraw, 30_000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    if (at === undefined) return;
    const timer = setTimeout(redraw, Math.max(0, at - Date.now()) + 50);
    return () => clearTimeout(timer);
  }, [at]);
}
