const page = ["bg", "side", "panel"];
const entry = ["side", "bg", "panel", "hover", "sel"];
const menu = ["panel", "hover"];
const at = (file: string) => `parts/frame/${file}.module.css`;

export const frame: Record<string, string[]> = {
  [`${at("MenuEntry")} .entry`]: entry,
  [`${at("MenuEntry")} .note`]: entry,
  [`${at("MenuEntry")} .state`]: entry,
  [`${at("MenuGroup")} .heading`]: page,
  [`${at("SidebarPerson")} .person`]: entry,
  [`${at("SidebarPerson")} .note`]: entry,
  [`${at("PageHead")} .title`]: page,
  [`${at("PageHead")} .count`]: page,
  [`${at("PageHead")} .text`]: page,
  [`${at("Path")} .step + .step::before`]: page,
  [`${at("Path")} .link`]: page,
  [`${at("Path")} .link:hover`]: page,
  [`${at("Path")} .current`]: page,
  [`${at("ViewMenu")} .current`]: ["input"],
  [`${at("ViewMenu")} .menu`]: ["panel"],
  [`${at("ViewMenu")} .heading`]: ["panel"],
  [`${at("ViewMenu")} .item`]: menu,
  [`${at("ViewMenu")} .state`]: menu,
  [`${at("FullWindow")} .window`]: ["bg"],
  [`${at("FullWindow")} .title`]: ["bg"],
  [`${at("FullWindow")} .done`]: ["bg"],
  [`${at("FullWindow")} .now`]: ["bg"],
  [`${at("FullWindow")} .next`]: ["bg"],
  [`${at("FullWindow")} .hint`]: ["bg"],
  [`${at("SettingsRow")} .heading`]: page,
  [`${at("SettingsRow")} .label`]: ["panel"],
  [`${at("SettingsRow")} .text`]: ["panel"],
  [`${at("PageState")} .text`]: page,
};
