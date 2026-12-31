// Text that was typed and not sent. It stays on this computer, for this person
// and this place, until it is sent or thrown away.
import { useRef, useState } from "react";

const keyOf = (person: string, place: string) =>
  `asmodeus.draft.${person}.${place}`;

function read<T>(key: string, empty: T): T {
  try {
    const kept = localStorage.getItem(key);
    return kept === null ? empty : (JSON.parse(kept) as T);
  } catch {
    return empty;
  }
}

/** Whether something that was not sent waits in a place. */
export function hasDraft(person: string, place: string) {
  return read<unknown>(keyOf(person, place), undefined) !== undefined;
}

/** Starts a text for a place that is opened next. What stands there stays. */
export function addToDraft(person: string, place: string, text: string) {
  const key = keyOf(person, place);
  const before = read(key, "").trimEnd();
  try {
    localStorage.setItem(
      key,
      JSON.stringify(before ? `${before}\n\n${text}` : text),
    );
  } catch {
    // The place opens without it.
  }
}

/**
 * `place` names the page and the item, for example "ticket/t1/note". `empty` is
 * what stands there without a draft: a text, or the fields of a form.
 */
export function useDraft<T>(person: string, place: string, empty: T) {
  const key = keyOf(person, place);
  const [now, setNow] = useState(() => {
    const value = read(key, empty);
    return { key, value, found: !same(value, empty), kept: true };
  });
  const nothing = useRef(empty);
  nothing.current = empty;

  // Another person or item: its own draft, in the same moment.
  let shown = now;
  if (now.key !== key) {
    const value = read(key, empty);
    shown = { key, value, found: !same(value, empty), kept: true };
    setNow(shown);
  }

  // Written with each letter, so that a sudden end loses nothing.
  const change = (value: T) => {
    let kept = true;
    try {
      if (same(value, nothing.current)) localStorage.removeItem(key);
      else localStorage.setItem(key, JSON.stringify(value));
    } catch {
      kept = false;
    }
    setNow({ key, value, found: false, kept });
  };
  return {
    value: shown.value,
    change,
    /** After sending, or when the person throws it away. */
    clear: () => change(nothing.current),
    /** It was there when the place was opened, so the page can say so. */
    found: shown.found,
    /** False when this computer did not take it. The page says “Not saved”. */
    kept: shown.kept,
  };
}

const same = (one: unknown, other: unknown) =>
  JSON.stringify(one) === JSON.stringify(other);
