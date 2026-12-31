import type {
  AppShort,
  Decision,
  Document,
  InboxCard,
  PersonShort,
  Screen,
  Ticket,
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
  /** The drawn screens that the card is about. */
  screens: Screen[];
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
  /** The ticket that the card is about, once it is read. */
  ticket?: Ticket | undefined;
  onAskFirst?: (() => void) | undefined;
  answered: (decision: Decision) => void;
  reload: () => void;
};

/** The answers of the card, for a place that is away from its buttons. */
export type Answers = {
  yes: { label: string; onPress: () => void };
  no: { label: string; onPress: () => void } | undefined;
};

/** What a kind of decision adds to the card. */
export type Body = {
  /** Hears how it can be answered, when this person may do that now. */
  show?: ReactNode | ((answers: Answers | undefined) => ReactNode);
  /** A button before the answers, to look at what is decided. */
  first?: { label: string; onPress: () => void } | undefined;
  /** A yes is not offered to what is not there to be read. */
  loaded?: boolean;
  /** Instead of the usual words on the yes button. */
  yes?: string;
  /** What goes with a yes. Nothing when a field is missing, which it shows. */
  send?: () => Record<string, unknown> | undefined;
  /** What is asked for a no, in place of the usual field. */
  back?: {
    before: ReactNode;
    label: string;
    /** What goes with it. Then no stage is chosen. */
    send: Record<string, unknown>;
    /** False while something that is shown first is not there. */
    ready: boolean;
  };
  /** Not looked at yet: a yes asks once more, and leads to it. */
  unseen?: { text: string; word: string; look: () => void } | undefined;
  /** Marked as not right: a yes turns into a change. */
  wrong?: string[];
  /** Open comments, which go along when it is sent back. */
  said?: string[];
  /** After an answer. */
  clear?: () => void;
};
