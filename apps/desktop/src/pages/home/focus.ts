/** Puts the focus into the message box, behind what is written there. */
export function focusBox(within: HTMLElement | null) {
  const box = within?.querySelector("textarea");
  box?.focus();
  box?.setSelectionRange(box.value.length, box.value.length);
}
