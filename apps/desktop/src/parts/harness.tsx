// The frame as the shared parts see it, for the tests.
import type { Me } from "@asmodeus/contracts";
import { act, render } from "@testing-library/react";
import type { ReactNode } from "react";
import { useRouter } from "../app/router.ts";
import { person } from "../app/testserver.ts";
import { useAsking } from "./asking.tsx";
import { type Parts, PartsContext, useParts } from "./context.ts";

export const frame = {} as Parts;

function Keep() {
  Object.assign(frame, useParts());
  return null;
}

type Props = { me: Me; children: ReactNode; away?: boolean };

function Frame({ me, children, away = false }: Props) {
  const router = useRouter(() => null);
  const asking = useAsking(router.address.split("?", 1)[0] ?? "", away);
  return (
    <PartsContext
      value={{
        me,
        address: router.address,
        go: router.go,
        ask: asking.ask,
        done: asking.done,
      }}
    >
      <Keep />
      {children}
      {asking.element}
    </PartsContext>
  );
}

/** Someone in a team of which they are not the only one. */
export const robin = person(["owner"]);

export function show(children: ReactNode, me: Me = robin) {
  const view = render(<Frame me={me}>{children}</Frame>);
  return {
    ...view,
    as: (next: Me) => view.rerender(<Frame me={next}>{children}</Frame>),
    /** The connection breaks. */
    breaks: () =>
      view.rerender(
        <Frame me={me} away>
          {children}
        </Frame>,
      ),
  };
}

export const run = (step: () => void) => act(async () => step());

/** Lets promises and the history of jsdom come to rest. */
export const wait = (ms = 20) =>
  act(() => new Promise<void>((done) => setTimeout(done, ms)));
