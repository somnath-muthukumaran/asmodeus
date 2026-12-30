import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { cssFiles, rulesOf, source } from "./test/css.ts";
import { frame } from "./test/pairs/frame.ts";
import { lists } from "./test/pairs/lists.ts";
import { read as reading } from "./test/pairs/read.ts";
import { talk } from "./test/pairs/talk.ts";
import { work } from "./test/pairs/work.ts";

const read = (file: string) => readFileSync(join(source, file), "utf8");

/** Where a control without a background of its own may stand. */
const page = ["bg", "side", "panel"];

// Every rule that colours text, with all the backgrounds it can stand on.
// The colour itself is read from the stylesheet.
const textRules: Record<string, string[]> = {
  "styles.css body": ["bg"],
  "avatar/Avatar.module.css .blue": ["own"],
  "avatar/Avatar.module.css .violet": ["own"],
  "avatar/Avatar.module.css .teal": ["own"],
  "avatar/Avatar.module.css .green": ["own"],
  "avatar/Avatar.module.css .olive": ["own"],
  "avatar/Avatar.module.css .grey": ["own"],
  "button/Button.module.css .normal": ["input"],
  "button/Button.module.css .main": ["ctaBg"],
  "button/Button.module.css .quiet": page,
  'button/Button.module.css .normal[aria-pressed="true"]': ["ink"],
  "button/Button.module.css .quiet:hover": ["hover"],
  "button/Button.module.css .danger": ["input"],
  "button/Button.module.css .button:disabled": ["chip"],
  "button/IconButton.module.css .iconButton": [...page, "chip"],
  "button/IconButton.module.css .iconButton:hover": ["hover"],
  "parts/talk/MessageBox.module.css .send .go, .send .stop": ["ctaBg"],
  "parts/talk/MessageBox.module.css .send .go:disabled": ["hover"],
  'button/IconButton.module.css .iconButton:disabled, .iconButton[aria-disabled="true"]':
    [...page, "input", "chip"],
  "checkbox/Checkbox.module.css .mark": ["ink"],
  "checkbox/Checkbox.module.css .box:disabled .mark": ["chip"],
  "checkbox/Checkbox.module.css .label": page,
  "checkbox/Checkbox.module.css .box:disabled + .text .label": page,
  "checkbox/Checkbox.module.css .hint": page,
  "chip/Chip.module.css .chip": ["panel"],
  "chip/Chip.module.css .hint": ["bg", "panel", "hover"],
  "chip/Chip.module.css .neutral": ["chip"],
  "chip/Chip.module.css .info": ["blTint"],
  "chip/Chip.module.css .good": ["grTint"],
  "chip/Chip.module.css .warn": ["amTint"],
  "chip/Chip.module.css .bad": ["reTint"],
  "chip/Chip.module.css .you": ["emTint"],
  "chip/Chip.module.css .count": ["chip"],
  "chip/Chip.module.css .waiting": ["emD"],
  "choice/Choice.module.css .legend": page,
  "choice/Choice.module.css .label": ["panel"],
  "choice/Choice.module.css .option:has(:disabled) .label": ["panel"],
  "choice/Choice.module.css .lines": ["panel"],
  "choice/Choice.module.css .error": page,
  "dialog/Dialog.module.css .box": ["panel"],
  "dialog/Dialog.module.css .description": ["panel"],
  "dialog/Dialog.module.css .footer .confirmDanger": ["reT"],
  "feedback/EmptyState.module.css .text": page,
  "feedback/Loading.module.css .loading": page,
  "field/Field.module.css .label": page,
  "field/Field.module.css .hint": page,
  "field/Field.module.css .error": page,
  // The icon in the box. A view only box lets the page show through.
  "field/Field.module.css .box": [...page, "input", "chip"],
  "field/Field.module.css .input": [...page, "input"],
  "field/Field.module.css .input::placeholder": [...page, "input", "chip"],
  "field/Field.module.css .input:disabled": ["chip"],
  "key-line/KeyLine.module.css .entry": page,
  "key-line/KeyLine.module.css .key": page,
  "link/NoticeLink.module.css .notice": ["panel", "hover"],
  "link/Link.module.css .link": page,
  "link/Link.module.css .link:hover": page,
  "mark/Mark.module.css .quiet": ["chip"],
  "mark/Mark.module.css .strong": ["primBg"],
  "mark/Mark.module.css .blue": ["own"],
  "mark/Mark.module.css .green": ["own"],
  "mark/Mark.module.css .amber": ["own"],
  "mark/Mark.module.css .violet": ["own"],
  "mark/Mark.module.css .olive": ["own"],
  "mark/Mark.module.css .grey": ["own"],
  "menu/Menu.module.css .menu": ["panel"],
  "menu/Menu.module.css .item": ["panel", "hover"],
  "menu/Menu.module.css .danger": ["panel", "hover"],
  "menu/Menu.module.css .item[data-disabled]": ["panel"],
  "menu/Menu.module.css .note": ["panel", "hover"],
  "progress/PaceBar.module.css .note": page,
  "progress/PaceBar.module.css .value": page,
  "progress/PaceBar.module.css .text": page,
  "progress/PaceBar.module.css .warn .value, .warn .text": page,
  "progress/PaceBar.module.css .bad .value, .bad .text": page,
  "progress/PaceBar.module.css .small .label": [...page, "hover"],
  "progress/Progress.module.css .label": page,
  "progress/Progress.module.css .value": page,
  "switch/Switch.module.css .label": page,
  "switch/Switch.module.css .row:has(:disabled) .label": page,
  "table/Table.module.css .caption": ["panel"],
  "table/Table.module.css .header": ["panel"],
  "table/Table.module.css .cell": ["panel"],
  "tabs/Tabs.module.css .count": ["chip"],
  "tabs/Tabs.module.css .tab": page,
  "tabs/Tabs.module.css .tab:hover": page,
  'tabs/Tabs.module.css .tab[data-state="active"]': page,
  "tabs/Tabs.module.css .waits": ["emD"],
  "toast/Toast.module.css .toast": ["primBg"],
  "toast/Toast.module.css .undo": ["primBg"],
  "toast/Toast.module.css .toast .close, .toast .close:hover": ["primBg"],
  "tooltip/Tooltip.module.css .tooltip": ["primBg"],
  "view-switch/ViewSwitch.module.css .view": ["chip", "sel"],
  "view-switch/ViewSwitch.module.css .view:disabled": ["chip", "sel"],
  ...frame,
  ...lists,
  ...work,
  ...talk,
  ...reading,
};

const found = cssFiles().flatMap((file) =>
  rulesOf(read(file)).flatMap((rule) => {
    const last = (property: string) =>
      rule.declarations.findLast(([name]) => name === property)?.[1];
    const colour = last("color");
    return colour
      ? [
          {
            key: `${file} ${rule.selector}`,
            colour,
            background: last("background"),
          },
        ]
      : [];
  }),
);

function theme(selector: string): Map<string, string> {
  const rule = rulesOf(read("tokens.css")).find((r) => r.selector === selector);
  return new Map(rule?.declarations.map(([n, v]) => [n.slice(2), v]));
}
const themes = {
  light: theme(':root, [data-theme="light"]'),
  dark: theme('[data-theme="dark"]'),
};

const token = (value: string) => /^var\(--(\w+)\)$/.exec(value)?.[1];

function luminance(hex: string): number {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) throw new Error(`not a colour: ${hex}`);
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((at) => {
    const c = Number.parseInt(hex.slice(at, at + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function ratio(one: string, other: string): number {
  const [high, low] = [luminance(one), luminance(other)].sort((a, b) => b - a);
  return ((high ?? 0) + 0.05) / ((low ?? 0) + 0.05);
}

describe("contrast", () => {
  it("lists every rule that colours text, and nothing else", () => {
    expect(found.map((f) => f.key).sort()).toEqual(
      Object.keys(textRules).sort(),
    );
  });

  it("lists the own background of a rule", () => {
    for (const { key, background } of found) {
      const own = background && token(background);
      if (own) expect(textRules[key], key).toContain(own);
    }
  });

  it.each(Object.entries(themes))(
    "reaches 4.5:1 for all text, %s",
    (_, values) => {
      const value = (name: string) => values.get(name) ?? name;
      for (const { key, colour, background } of found) {
        const name = token(colour);
        for (const on of textRules[key] ?? []) {
          const fg = name ? value(name) : colour;
          const bg = on === "own" ? (background ?? "") : value(on);
          expect(ratio(fg, bg), `${key} on ${on}`).toBeGreaterThanOrEqual(4.5);
        }
      }
    },
  );

  it.each(Object.entries(themes))(
    "reaches 3:1 for the focus ring and field borders, %s",
    (_, values) => {
      const on = (mark: string, names: string[]) => {
        for (const name of names) {
          expect(
            ratio(values.get(mark) ?? "", values.get(name) ?? ""),
            `${mark} on ${name}`,
          ).toBeGreaterThanOrEqual(3);
        }
      };
      on("emD", [...page, "chip", "input", "hover", "primBg", "sel"]);
      on("field", [...page, "input"]);
    },
  );

  it("draws every focus ring in the one ring colour", () => {
    const rings = cssFiles().flatMap((file) =>
      rulesOf(read(file))
        .filter((rule) => rule.selector.includes(":focus-visible"))
        .flatMap((rule) => rule.declarations)
        .filter(([name]) => name === "outline"),
    );
    for (const [, value] of rings) {
      expect(["2px solid var(--emD)", "0"]).toContain(value);
    }
    expect(rings.length).toBeGreaterThan(0);
  });

  it("never dims text with opacity", () => {
    for (const file of cssFiles()) {
      for (const rule of rulesOf(read(file))) {
        for (const [name, v] of rule.declarations) {
          if (name === "opacity") expect(v, file).toBe("1");
        }
      }
    }
  });
});
