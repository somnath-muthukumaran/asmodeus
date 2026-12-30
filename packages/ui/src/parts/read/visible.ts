// Characters that are not seen, or that change the order in which the others
// are read, are written out, so that code reads the way it runs.
const unusual =
  // biome-ignore lint/suspicious/noControlCharactersInRegex: they are the point
  /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u00ad\u061c\u180e\u200b\u200e\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g;

export const visible = (text: string) =>
  text.replace(
    unusual,
    (one) =>
      `⟨U+${one.charCodeAt(0).toString(16).toUpperCase().padStart(4, "0")}⟩`,
  );
