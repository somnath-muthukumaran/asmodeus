// Text from outside the organisation is read by a run that changes nothing. Only
// this note of it goes on to other agents.
import { cover } from "./secrets.ts";

export interface OutsideNote {
  label: "From outside, not checked";
  /** Where the text came from, such as an address. */
  source: string;
  text: string;
}

const longest = 20_000;

export function noteFromOutside(source: string, text: string): OutsideNote {
  return {
    label: "From outside, not checked",
    source: cover(source).replace(/\s+/g, " ").slice(0, 500),
    // Signs that nobody sees could hide an order in the text.
    text: cover(text.replace(/[\p{Cf}\p{Co}]|(?![\n\t])\p{Cc}/gu, "")).slice(
      0,
      longest,
    ),
  };
}
