import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";
import "./matchers.ts";

// What Radix expects from a browser and jsdom does not have.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
Element.prototype.hasPointerCapture ??= () => false;
Element.prototype.releasePointerCapture ??= () => {};
Element.prototype.scrollIntoView ??= () => {};

afterEach(() => {
  cleanup();
  for (const name of [...document.documentElement.getAttributeNames()]) {
    document.documentElement.removeAttribute(name);
  }
});
