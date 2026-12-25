import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { App } from "./App.tsx";

test("says that the app is running", () => {
  expect(renderToStaticMarkup(<App />)).toContain("Asmodeus is running.");
});
