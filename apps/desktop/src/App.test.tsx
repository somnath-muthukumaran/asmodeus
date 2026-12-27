import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { App, Engine } from "./App.tsx";

test("says at first that it is starting", () => {
  expect(renderToStaticMarkup(<App />)).toContain("Starting…");
});

test("says what stopped and offers to try again", () => {
  const html = renderToStaticMarkup(
    <Engine
      engine={{
        state: "stopped",
        message: "The server stopped and could not be started again.",
        details: "no such file",
      }}
      onRetry={() => {}}
    />,
  );
  expect(html).toContain("The server stopped and could not be started again.");
  expect(html).toContain("Try again");
  expect(html).toContain("Technical details");
  expect(html).toContain("no such file");
});
