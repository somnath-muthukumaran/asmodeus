import { Button, EmptyState, Loading } from "@asmodeus/ui";
import { useEffect, useState } from "react";
import { Frame } from "./app/Frame.tsx";
import { type EngineState, retryEngine, watchEngine } from "./shell/index.ts";
import "@asmodeus/ui/styles.css";

/** What the programs of the app are doing, as long as they are not ready. */
export function Engine({
  engine,
  onRetry,
}: {
  engine: Exclude<EngineState, { state: "ready" }>;
  onRetry: () => void;
}) {
  if (engine.state === "starting") return <Loading text="Starting…" />;
  if (engine.state === "outside")
    return <p>This page is not open in the Asmodeus app.</p>;
  return (
    <>
      <EmptyState
        role="alert"
        title={engine.message}
        action={<Button onClick={onRetry}>Try again</Button>}
      />
      {engine.details && (
        <details>
          <summary>Technical details</summary>
          <pre>{engine.details}</pre>
        </details>
      )}
    </>
  );
}

export function App() {
  const [engine, setEngine] = useState<EngineState>({ state: "starting" });
  useEffect(() => watchEngine(setEngine), []);
  if (engine.state === "ready") {
    return (
      <Frame
        key={engine.url}
        url={engine.url}
        secret={engine.secret}
        team={engine.team}
      />
    );
  }
  return (
    <main>
      <Engine engine={engine} onRetry={() => void retryEngine()} />
    </main>
  );
}
