// What every shared part needs from the frame: the person, the address, and the
// one place that asks and reports.
import type { Me } from "@asmodeus/contracts";
import { createContext, useContext } from "react";

export type Question = {
  title: string;
  /** What will happen. */
  text: string;
  /** The words on the button that does it. */
  confirmLabel: string;
  danger?: boolean;
  run: () => void | Promise<void>;
};

export type Parts = {
  me: Me;
  address: string;
  go: (to: string, replace?: boolean) => void;
  /** The way to the page before, for the head of a page. */
  back?: { label: string; title: string; onClick: () => void } | undefined;
  /** For big actions: asks first. */
  ask: (question: Question) => void;
  /** For small actions: says what was done, and offers to take it back. */
  done: (message: string, undo?: () => void | Promise<void>) => void;
};

export const PartsContext = createContext<Parts | undefined>(undefined);

export function useParts(): Parts {
  const parts = useContext(PartsContext);
  if (!parts) throw new Error("This part stands outside the frame.");
  return parts;
}
