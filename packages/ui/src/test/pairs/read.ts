const page = ["bg", "side", "panel"];
const line = ["panel", "grTint", "reTint"];
const at = (file: string) => `parts/read/${file}.module.css`;
const documents = "parts/document/document.module.css";

export const read: Record<string, string[]> = {
  [`${at("DocumentText")} .document`]: page,
  [`${at("DocumentText")} .document :where(a)`]: page,
  [`${at("DocumentText")} .document :where(a:hover)`]: page,
  [`${at("DocumentText")} .document :where(blockquote)`]: page,
  [`${at("CodeBlock")} .block`]: ["side"],
  [`${at("CodeBlock")} .file`]: ["side"],
  [`${at("CodeBlock")} .number`]: ["side"],
  [`${at("ChangeLines")} .lines`]: line,
  [`${at("ChangeLines")} .number`]: line,
  [`${at("ChangeLines")} .press`]: line,
  [`${at("ChangeLines")} .press:hover`]: line,
  [`${at("ChangeLines")} .plus`]: ["primBg"],
  [`${at("ChangeLines")} .added .sign`]: ["grTint"],
  [`${at("ChangeLines")} .removed .sign`]: ["reTint"],
  [`${at("ChangeLines")} .fold`]: ["side"],
  [`${at("ChangeLines")} .fold:hover`]: ["hover"],
  [`${at("ChangeLines")} .gap`]: ["side"],
  [`${at("CommentBeside")} .comment`]: ["panel"],
  [`${at("CommentBeside")} .when`]: ["panel"],
  [`${at("CommentBeside")} .note`]: ["panel"],
  [`${documents} .parts`]: page,
  [`${documents} .parts :where(mark)`]: ["amTint"],
  [`${documents} .parts :where(ins), .suggested :where(ins), .both :where(ins)`]:
    ["grTint"],
  [`${documents} .parts :where(del), .suggested :where(del), .both :where(del)`]:
    ["reTint"],
  [`${documents} .added`]: ["grTint"],
  [`${documents} .removed`]: ["reTint"],
  [`${documents} .suggested`]: ["panel"],
  [`${documents} .note`]: page,
  [`${documents} .problem`]: page,
  [`${documents} .versions > section`]: ["panel"],
  [`${documents} .title`]: ["panel"],
};
