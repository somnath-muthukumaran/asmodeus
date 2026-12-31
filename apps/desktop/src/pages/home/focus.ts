/** Puts the focus into the message box, behind what is written there. */
export function focusBox(within: HTMLElement | null) {
  const box = within?.querySelector("textarea");
  box?.focus();
  box?.setSelectionRange(box.value.length, box.value.length);
}

/**
 * The same on a page that has just come. Whoever is on a button of it already
 * keeps the focus: the next key is meant for that button.
 */
export function startInBox(within: HTMLElement | null) {
  const on = document.activeElement?.closest("#content button, #content a");
  if (!on) focusBox(within);
}
