// HTML that stands in written text is left out, and what only looks like it,
// such as List<string> or <name>, stays as typed. No element is made of either:
// the parser does not read HTML, so all that is left is text.

/** The elements of HTML and SVG. */
const elements =
  "a|abbr|acronym|address|animate|animateMotion|animateTransform|applet|area|article|aside|audio|b|base|basefont|bdi|bdo|bgsound|big|blink|blockquote|body|br|button|canvas|caption|center|circle|cite|clipPath|code|col|colgroup|data|datalist|dd|defs|del|desc|details|dfn|dialog|dir|div|dl|dt|ellipse|em|embed|feBlend|feColorMatrix|feComponentTransfer|feComposite|feConvolveMatrix|feDiffuseLighting|feDisplacementMap|feDistantLight|feDropShadow|feFlood|feFuncA|feFuncB|feFuncG|feFuncR|feGaussianBlur|feImage|feMerge|feMergeNode|feMorphology|feOffset|fePointLight|feSpecularLighting|feSpotLight|feTile|feTurbulence|fieldset|figcaption|figure|filter|font|footer|foreignObject|form|frame|frameset|g|h1|h2|h3|h4|h5|h6|head|header|hgroup|hr|html|i|iframe|image|img|input|ins|isindex|kbd|keygen|label|legend|li|line|linearGradient|link|listing|main|map|mark|marker|marquee|mask|menu|menuitem|meta|metadata|meter|mpath|nav|nobr|noembed|noframes|noscript|object|ol|optgroup|option|output|p|param|path|pattern|picture|plaintext|polygon|polyline|portal|pre|progress|q|radialGradient|rb|rect|rp|rt|rtc|ruby|s|samp|script|search|section|select|set|slot|small|source|spacer|span|stop|strike|strong|style|sub|summary|sup|svg|switch|symbol|table|tbody|td|template|text|textarea|textPath|tfoot|th|thead|time|title|tr|track|tspan|tt|u|ul|use|var|video|view|wbr|xmp";

const attribute = `[a-z_:][\\w.:-]*(?:\\s*=\\s*(?:"[^"]*"|'[^']*'|[^\\s"'=<>\`]+))?`;
const rest = `(?:[\\s/]+${attribute})*[\\s/]*>`;

/** Tried at each "<", the first that fits wins. */
const html = [
  /<!--[\s\S]*?-->/,
  // With what is between the tags: that is not text of the document.
  new RegExp(
    `<(script|style|iframe|object|template)(?=[\\s/>])${rest}(?<!/>)[\\s\\S]*?</\\1\\s*>`,
  ),
  new RegExp(`</?(?:${elements})(?=[\\s/>])${rest}`),
  // Unfinished: only where nothing but attributes can be meant.
  new RegExp(
    `</?(?:${elements})(?:(?=[ \\t]*$)|(?:\\s+${attribute.replace(")?", ")")})+)`,
  ),
].map((one) => new RegExp(one.source, "imy"));

/** `code` holds the ranges that are code, where all stays as it is. */
export function withoutHtml(source: string, code: [number, number][]) {
  let out = "";
  let from = 0;
  for (
    let at = source.indexOf("<");
    at >= 0;
    at = source.indexOf("<", at + 1)
  ) {
    if (at < from || code.some(([start, end]) => at >= start && at < end)) {
      continue;
    }
    for (const one of html) {
      one.lastIndex = at;
      const found = one.exec(source)?.[0];
      if (!found) continue;
      // A break between two words stays a break between them.
      out += source.slice(from, at) + (/^<br\b/i.test(found) ? " " : "");
      from = at + found.length;
      break;
    }
  }
  return out + source.slice(from);
}

type Node = {
  type: string;
  ordered?: boolean | null;
  data?: { hProperties?: { value?: number } };
  children?: Node[];
  position?: { start: { offset?: number }; end: { offset?: number } };
};

const codeIn = (node: Node): [number, number][] =>
  node.type === "code" || node.type === "inlineCode"
    ? [[node.position?.start.offset ?? 0, node.position?.end.offset ?? 0]]
    : (node.children ?? []).flatMap(codeIn);

/** A list that skips a number keeps it: people name points by their numbers. */
function keepNumbers(node: Node, source: string) {
  let next: number | undefined;
  for (const child of node.children ?? []) {
    if (node.type === "list" && node.ordered) {
      const from = child.position?.start.offset ?? 0;
      const number = Number(/^\d+/.exec(source.slice(from, from + 10))?.[0]);
      if (next !== undefined && number > next) {
        child.data = { hProperties: { value: number } };
      }
      next = (number > (next ?? -1) ? number : (next ?? 0)) + 1;
    }
    keepNumbers(child, source);
  }
}

type Parser = {
  data: () => object;
  parse: (source: string) => unknown;
};

/** The plugin: reads once to find the code, and again without the HTML. */
export function noHtml(this: unknown) {
  const parser = this as Parser;
  const data = parser.data() as { micromarkExtensions?: object[] };
  data.micromarkExtensions = [
    ...(data.micromarkExtensions ?? []),
    { disable: { null: ["htmlFlow", "htmlText"] } },
  ];
  return (tree: unknown, file: { value: unknown }) => {
    const source = String(file.value);
    const left = withoutHtml(source, codeIn(tree as Node));
    const read = left === source ? tree : parser.parse(left);
    keepNumbers(read as Node, left);
    // biome-ignore lint/suspicious/noExplicitAny: the tree of the parser
    return read as any;
  };
}
