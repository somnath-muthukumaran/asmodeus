import type {
  AppShort,
  Decision,
  Document,
  InboxCard,
  PersonShort,
} from "@asmodeus/contracts";
import type { ReactNode } from "react";

export type Read<T> = {
  data: T | undefined;
  loading: boolean;
  error: string | undefined;
  reload: () => void;
};

/** What the card and its preview are made of. */
export type Ctx = {
  card: InboxCard;
  /** As it is now, also after an own answer. */
  decision: Decision;
  people: PersonShort[];
  app: AppShort | undefined;
  /** Every decision about the item. */
  decisions: Decision[];
  documents: Read<Document[]> | undefined;
  /** Who changed by hand what the card is about. */
  authors: string[];
  /** An answer can be given now, so choices can be made. */
  answering: boolean;
  now: number;
  /** The answers stay in reach while this card is in view. */
  chosen: boolean;
  openIt?: ReactNode;
  onAskFirst?: (() => void) | undefined;
  answered: (decision: Decision) => void;
  reload: () => void;
};

/** What a kind of decision adds to the card. */
export type Body = {
  show?: ReactNode;
  /** A yes is not offered to what is not there to be read. */
  loaded?: boolean;
  /** Instead of the usual words on the yes button. */
  yes?: string;
  /** What goes with a yes. Nothing when a field is missing, which it shows. */
  send?: () => Record<string, unknown> | undefined;
  /** Marked as not right: a yes turns into a change. */
  wrong?: string[];
  /** After an answer. */
  clear?: () => void;
};
