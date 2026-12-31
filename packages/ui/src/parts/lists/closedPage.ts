// Builds a drawn screen inside a closed frame of this page, so that the places of
// its texts can be measured. Nothing in it can run: the frame allows no script,
// and whatever could start one or fetch something is left out before.

const left =
  "script, noscript, iframe, frame, object, embed, base, link, meta, template";
/** Where a text stands that nobody sees. */
const unseen = "script, style, title, noscript, template, textarea";

export type ScreenText = {
  /** With one space between words. */
  text: string;
  /** Which one it is of those that say the same, from 0. */
  nth: number;
};

export type PlacedText = ScreenText & {
  x: number;
  y: number;
  width: number;
  height: number;
};

const oneLine = (text: string) => text.trim().split(/\s+/).join(" ");

/** Fills the frame and gives its texts, in the order of the file. */
export function fill(
  frame: Document,
  html: string,
): { node: Text; text: ScreenText }[] {
  const page = new DOMParser().parseFromString(html, "text/html");
  const seen = new Map<string, number>();
  const found: { node: Text; text: ScreenText }[] = [];
  const styles = [...page.querySelectorAll("style")].map(
    (one) => one.textContent ?? "",
  );
  const texts = page.createTreeWalker(page, NodeFilter.SHOW_TEXT);
  while (texts.nextNode()) {
    const node = texts.currentNode as Text;
    const text = oneLine(node.data);
    if (!text || node.parentElement?.closest(unseen)) continue;
    const nth = seen.get(text) ?? 0;
    seen.set(text, nth + 1);
    found.push({ node, text: { text, nth } });
  }
  for (const one of page.querySelectorAll(`${left}, style`)) one.remove();
  for (const one of page.querySelectorAll("*"))
    for (const { name, value } of [...one.attributes])
      if (
        /^on/i.test(name) ||
        (/^(?:src|srcset|href|xlink:href|action|formaction|poster|data)$/i.test(
          name,
        ) &&
          !/^\s*(?:data:image\/|#)/i.test(value))
      )
        one.removeAttribute(name);

  const root = frame.documentElement;
  for (const { name, value } of page.documentElement.attributes)
    if (name !== "style") root.setAttribute(name, value);
  frame.body.replaceWith(frame.adoptNode(page.body));
  // A strict page takes no styles that are written into it, but it takes these.
  const Sheet = (frame.defaultView as (Window & typeof globalThis) | null)
    ?.CSSStyleSheet;
  if (Sheet && "adoptedStyleSheets" in frame)
    frame.adoptedStyleSheets = styles.map((text) => {
      const sheet = new Sheet();
      sheet.replaceSync(text);
      return sheet;
    });
  for (const one of frame.querySelectorAll<HTMLElement>("[style]"))
    one.style.cssText = one.getAttribute("style") ?? "";
  return found;
}

/** Where each text stands on the page. Those that nobody sees are left out. */
export function measure(
  frame: Document,
  texts: { node: Text; text: ScreenText }[],
): PlacedText[] {
  return texts.flatMap(({ node, text }) => {
    if (!node.isConnected) return [];
    const range = frame.createRange();
    range.selectNodeContents(node);
    const { x, y, width, height } = range.getBoundingClientRect();
    if (!width || !height) return [];
    const style =
      node.parentElement &&
      frame.defaultView?.getComputedStyle(node.parentElement);
    if (style?.visibility === "hidden") return [];
    return [{ ...text, x, y, width, height }];
  });
}
