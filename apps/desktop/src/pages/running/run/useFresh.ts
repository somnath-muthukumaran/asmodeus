import { useEffect, useRef, useState } from "react";

/**
 * What an agent does now and its tokens come with no event. While something
 * works it is asked for again, and the times move on in any case.
 */
export function useFresh(working: boolean, reload: () => void) {
  const latest = useRef(reload);
  latest.current = reload;
  const [, redraw] = useState(0);
  useEffect(() => {
    const timer = setInterval(
      () => {
        if (document.visibilityState === "hidden") return;
        if (working) latest.current();
        else redraw((n) => n + 1);
      },
      working ? 5000 : 30_000,
    );
    return () => clearInterval(timer);
  }, [working]);
}
