import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { App, Engine } from "./App.tsx";
import type { EngineState } from "./shell/index.ts";

const show = (engine: EngineState) =>
  renderToStaticMarkup(<Engine engine={engine} onRetry={() => {}} />);

test("says at first that it is starting", () => {
  expect(renderToStaticMarkup(<App />)).toContain("Starting…");
});

test("says that the app is running, and never shows the secret", () => {
  const html = show({
    state: "ready",
    url: "http://127.0.0.1:1",
    secret: "made-up-secret",
  });
  expect(html).toContain("Asmodeus is running.");
  expect(html).not.toContain("made-up-secret");
});

test("says what stopped and offers to try again", () => {
  const html = show({
    state: "stopped",
    message: "The server stopped and could not be started again.",
    details: "no such file",
  });
  expect(html).toContain("The server stopped and could not be started again.");
  expect(html).toContain("Try again");
  expect(html).toContain("Technical details");
  expect(html).toContain("no such file");
});
