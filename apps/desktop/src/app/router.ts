// Addresses with the History API. Each entry of the history has a key, and what
// belongs to it is kept here: its address, its scroll place and the one before.
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

type Entry = { address: string; scroll: number; before?: string };

const entries = new Map<string, Entry>();
let made = 0;
const newKey = () => `${Date.now().toString(36)}-${++made}`;
const address = () => location.pathname + location.search;
const pathOf = (of: string) => of.split("?", 1)[0];

/** The key of the entry the browser is at. An unknown one gets its own. */
function current(): string {
  const known = (history.state as { key?: string } | null)?.key;
  if (known && entries.get(known)?.address === address()) return known;
  const key = newKey();
  history.replaceState({ key }, "");
  entries.set(key, { address: address(), scroll: 0 });
  return key;
}

/** `scroller` gives what scrolls the page that is shown. */
export function useRouter(scroller: () => HTMLElement | null) {
  const [at, setAt] = useState(() => ({ key: current(), address: address() }));
  const key = useRef(at.key);
  const scrollOf = useRef(scroller);
  scrollOf.current = scroller;

  const leave = useCallback(() => {
    const entry = entries.get(key.current);
    if (entry) entry.scroll = scrollOf.current()?.scrollTop ?? 0;
  }, []);
  const show = useCallback((next: string) => {
    key.current = next;
    setAt({ key: next, address: address() });
  }, []);

  /** With `replace`, Back does not return to the page that is left. */
  const go = useCallback(
    (to: string, replace = false) => {
      if (to === address()) return;
      leave();
      if (replace) {
        const entry = entries.get(key.current);
        const same = pathOf(to) === location.pathname;
        history.replaceState({ key: key.current }, "", to);
        entries.set(key.current, {
          ...entry,
          address: to,
          scroll: same ? (entry?.scroll ?? 0) : 0,
        });
        show(key.current);
      } else {
        const next = newKey();
        history.pushState({ key: next }, "", to);
        entries.set(next, { address: to, scroll: 0, before: key.current });
        show(next);
      }
    },
    [leave, show],
  );

  useEffect(() => {
    // The browser would scroll the window, not the page.
    history.scrollRestoration = "manual";
    const moved = () => {
      leave();
      show(current());
    };
    addEventListener("popstate", moved);
    // It may have moved after it was drawn and before anybody listened.
    if (entries.get(key.current)?.address !== address()) show(current());
    return () => removeEventListener("popstate", moved);
  }, [leave, show]);

  useLayoutEffect(() => {
    const element = scrollOf.current();
    if (element) element.scrollTop = entries.get(at.key)?.scroll ?? 0;
  }, [at.key]);

  const before = entries.get(entries.get(at.key)?.before ?? "")?.address;
  return { address: at.address, before, go, back: () => history.back() };
}

/** Takes the presses on links to pages of the app. */
export function useLinks(open: (to: string) => void) {
  const latest = useRef(open);
  latest.current = open;
  useEffect(() => {
    const pressed = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
        return;
      }
      const link = (event.target as Element).closest?.("a[href]");
      const to = link?.getAttribute("href");
      if (!link || link.hasAttribute("target")) return;
      // A place in the page gets the focus, and the address stays as it is.
      if (to?.startsWith("#")) {
        event.preventDefault();
        document.getElementById(to.slice(1))?.focus();
        return;
      }
      if (!to?.startsWith("/") || to.startsWith("//")) return;
      event.preventDefault();
      latest.current(to);
    };
    document.addEventListener("click", pressed);
    return () => document.removeEventListener("click", pressed);
  }, []);
}
