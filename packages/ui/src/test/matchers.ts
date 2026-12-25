import { expect } from "vitest";

// The few DOM checks the tests need.
const say = (pass: boolean, what: string, got: unknown) => ({
  pass,
  message: () => `expected the element ${what}, got ${String(got)}`,
});

const described = (element: Element) =>
  (element.getAttribute("aria-describedby") ?? "")
    .split(" ")
    .filter(Boolean)
    .map((id) => document.getElementById(id)?.textContent ?? "")
    .join(" ");

expect.extend({
  toHaveFocus(element: Element) {
    const active = document.activeElement;
    return say(active === element, "to have the focus", active?.outerHTML);
  },
  toBeChecked(element: Element) {
    const state = element.getAttribute("aria-checked");
    return say(state === "true", "to be checked", state);
  },
  toBeDisabled(element: Element) {
    return say(element.matches(":disabled"), "to be disabled", element);
  },
  toHaveValue(element: HTMLInputElement, value: string) {
    return say(element.value === value, `to hold ${value}`, element.value);
  },
  toHaveAttribute(element: Element, name: string, value?: string) {
    const found = element.getAttribute(name);
    const pass = value === undefined ? found !== null : found === value;
    return say(pass, `to have ${name}="${value ?? ""}"`, found);
  },
  toHaveAccessibleDescription(element: Element, text: string) {
    const found = described(element);
    return say(found === text, `to be described by "${text}"`, found);
  },
});

declare module "vitest" {
  interface Matchers<R> {
    toHaveFocus(): R;
    toBeChecked(): R;
    toBeDisabled(): R;
    toHaveValue(value: string): R;
    toHaveAttribute(name: string, value?: string): R;
    toHaveAccessibleDescription(text: string): R;
  }
}
