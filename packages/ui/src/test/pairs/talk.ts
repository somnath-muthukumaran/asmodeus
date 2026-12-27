/** Every rule in parts/talk that colours text, with the backgrounds it can stand on. */
const page = ["bg", "side", "panel"];
// A message of a person stands on chip, one of the app on panel.
const message = ["chip", "panel"];

export const talk: Record<string, string[]> = Object.fromEntries(
  Object.entries({
    "Files .drop": ["bg", "hover"],
    "Files .drop:disabled": ["bg"],
    "Files .note": [...page, "hover"],
    "Files .icon": ["chip"],
    "Files .error": page,
    "Files .agent": page,
    "Message .head": message,
    "Message .text": message,
    "Message .writing": message,
    "Message .failed": message,
    "MessageBox .word": ["panel"],
    "MessageBox .failed .word": ["panel"],
    "MessageBox .text": ["input", "hover"],
    "MessageBox .text::placeholder": ["input", "hover"],
    "MessageBox .offline": page,
    "MessageBox .error": page,
    "TalkEvent .text": page,
    "WishCard .kind": ["panel"],
    "WishCard .yours": ["panel"],
    "WishCard .text": ["panel"],
    "WishCard .amount": ["panel"],
    "WishCard .line": ["panel"],
    "WishCard .after": ["bg"],
    "WishCard .working": ["panel"],
    "WishCard .state": ["chip"],
  }).map(([key, on]) => [`parts/talk/${key.replace(" ", ".module.css ")}`, on]),
);
