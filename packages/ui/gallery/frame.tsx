import { useState } from "react";
import {
  Button,
  Flyout,
  FullWindow,
  IconButton,
  JumpBox,
  Logo,
  Mark,
  MenuEntry,
  MenuGroup,
  PaceBar,
  PageHead,
  PageState,
  type PageStateKind,
  Path,
  SettingsGroup,
  SettingsRow,
  Sidebar,
  SidebarButton,
  SidebarPerson,
  SidebarSwitch,
  Steps,
  Switch,
  TextList,
  ViewMenu,
  ViewSwitch,
} from "../src/index.ts";
import local from "./frame.module.css";
import styles from "./gallery.module.css";
import { Row, Section, views } from "./section.tsx";

const longName =
  "Winter vegetables for the raised beds behind the old greenhouse wall";
const longWord = "Sauerkrautfermentationsgefässdeckelhalterung".repeat(2);
const many = Array.from({ length: 500 }, (_, at) => `Seed packet ${at + 1}`);
const steps = ["Soil", "Seeds", "Water", "Light", "Harvest"];
const kinds: PageStateKind[] = [
  "loading",
  "empty",
  "no_match",
  "error",
  "view_only",
  "offline",
];

/** Finds a packet among many. */
function Finder() {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [active, setActive] = useState(0);
  const [all, setAll] = useState(false);
  const words = search.trim().toLowerCase();
  const found = many.filter((one) => one.toLowerCase().includes(words));
  return (
    <>
      <Button onClick={() => setOpen(true)}>Find a packet</Button>
      <JumpBox
        open={open}
        onOpenChange={setOpen}
        label="Find in the shed"
        value={search}
        onValueChange={(value) => {
          setSearch(value);
          setActive(0);
        }}
        scope={{
          word: all ? "All sheds" : "Tool shed",
          hint: all ? "Look only in the tool shed" : "Look in all sheds",
          onClick: () => setAll(!all),
        }}
        filters={[
          { value: "all", label: "All", count: found.length },
          { value: "seed", label: "Seeds", count: found.length },
          { value: "tool", label: "Tools", count: 0 },
        ]}
        filter={filter}
        onFilterChange={setFilter}
        sections={
          filter === "tool" || !found.length
            ? []
            : [
                {
                  name: "Seeds",
                  rows: found.slice(0, 8).map((title, at) => ({
                    id: title,
                    icon: "knowledge",
                    title: at === 1 ? `${title} ${longName}` : title,
                    note: at === 2 ? longWord : `S-${at}`,
                    place: at === 1 ? "Greenhouse" : undefined,
                    state: { tone: at ? "good" : "you", word: "Dry" },
                    when: "2 h ago",
                    onOpen: () => {},
                  })),
                },
              ]
        }
        active={active}
        onActiveChange={setActive}
        message={
          (filter === "tool" || !found.length) && <p>Nothing in the shed.</p>
        }
        foot={`${found.length} packets`}
      />
    </>
  );
}

function SideMenu({ collapsed }: { collapsed: boolean }) {
  const [at, setAt] = useState("Orchard");
  const entry = (label: string) => ({
    label,
    collapsed,
    current: at === label,
    onClick: () => setAt(label),
  });
  return (
    <nav
      aria-label={collapsed ? "Narrow garden menu" : "Garden menu"}
      className={`${local.side} ${collapsed ? local.narrow : ""}`}
    >
      <MenuGroup heading="Outdoors" collapsed={collapsed}>
        <MenuEntry icon="home" {...entry("Orchard")} />
        <MenuEntry
          icon="inbox"
          {...entry("Letters")}
          count={{ value: 6, label: "6 to open" }}
        />
        <MenuEntry
          icon="running"
          {...entry("Sprinklers")}
          state={{ value: 1, label: "1 running", busy: true }}
        />
        <MenuEntry
          icon="arsenal"
          {...entry("Shed")}
          note="Tools and pots"
          state={{ value: 3, label: "3 asleep" }}
        />
        {!collapsed && <MenuEntry inner {...entry("Seeds in the shed")} />}
        <MenuEntry icon="knowledge" {...entry(longName)} />
        <MenuEntry
          icon="settings"
          label="Almanac"
          href="#almanac"
          collapsed={collapsed}
        />
      </MenuGroup>
      <MenuGroup heading="Nothing planted" collapsed={collapsed} />
    </nav>
  );
}

function Bar({ collapsed }: { collapsed: boolean }) {
  const [narrow, setNarrow] = useState(collapsed);
  const word = narrow ? "Spread out" : "Fold away";
  return (
    <div className={local.bar}>
      <Sidebar
        label={collapsed ? "Narrow shed bar" : "Shed bar"}
        collapsed={narrow}
        head={<Logo label="Shed" variant={narrow ? "small" : "full"} />}
        toggle={{ label: word, onClick: () => setNarrow(!narrow) }}
        person={
          <SidebarPerson
            name="Ada Bellweather-Longfellow"
            note="Keeper of seeds, Waterer"
            collapsed={narrow}
            items={[{ label: "Preferences", onSelect: () => {} }]}
          />
        }
        tools={
          <>
            <IconButton icon="help" label="Ask" aria-current="page" />
            <IconButton icon="moon" label="Night" />
          </>
        }
      >
        <MenuGroup>
          <MenuEntry icon="home" label="Orchard" collapsed={narrow} />
          {!narrow && <MenuEntry label="Words only" />}
        </MenuGroup>
      </Sidebar>
    </div>
  );
}

function Allotment({ collapsed = false }: { collapsed?: boolean }) {
  const [at, setAt] = useState("North");
  const plot = (label: string, note: string, value = 0) => ({
    label,
    note,
    mark: label.slice(0, 2).toUpperCase(),
    current: at === label,
    count: { value, label: `${value} to water` },
    onSelect: () => setAt(label),
  });
  return (
    <div className={`${local.side} ${collapsed ? local.narrow : ""}`}>
      <SidebarSwitch
        action={collapsed ? "Change the narrow plot" : "Change plot"}
        name={at}
        note="Plot in Meadow Lane"
        mark={at.slice(0, 2).toUpperCase()}
        collapsed={collapsed}
        groups={[
          {
            heading: "Plots in Meadow Lane",
            items: [
              plot("North", "Beans and peas", 4),
              plot("South", "Lies fallow"),
              plot(longWord, longName, 1200),
            ],
          },
          {
            items: [
              { label: "Rent a plot", icon: "plus", onSelect: () => {} },
              { label: "Look after plots", icon: "gear", onSelect: () => {} },
            ],
          },
        ]}
      />
      <SidebarButton
        icon="plus"
        label="Sow"
        keys="⌘N"
        keyshortcuts="Meta+N"
        collapsed={collapsed}
        onClick={() => {}}
      />
      <SidebarButton
        icon="search"
        label="Find a packet"
        quiet
        collapsed={collapsed}
        onClick={() => {}}
      />
      {!collapsed && <Finder />}
      {!collapsed && (
        <Flyout
          title="Water butt"
          note="Looked at 5 min ago"
          trigger={<Button>Water left</Button>}
          actions={<IconButton icon="stale" label="Look into the butt" />}
        >
          <PaceBar
            label="Barrel"
            note="Refilled at 18:00"
            used={0.42}
            pace={0.55}
            paceLabel="Where it should be"
            valueText="42%"
            text="Lasts until rain"
          />
        </Flyout>
      )}
    </div>
  );
}

function Window() {
  const [open, setOpen] = useState(false);
  const [asking, setAsking] = useState(false);
  const [at, setAt] = useState(1);
  return (
    <>
      <Button onClick={() => setOpen(true)}>Plant a bed</Button>
      <FullWindow
        open={open}
        onOpenChange={setOpen}
        title="Kitchen garden · New bed"
        steps={steps.map((label, step) => ({
          label,
          state: step < at ? "done" : step === at ? "now" : "next",
        }))}
        {...(at > 0 && { back: { onClick: () => setAt(at - 1) } })}
        next={{
          onClick: () => setAt(Math.min(at + 1, steps.length - 1)),
          disabled: at === steps.length - 1,
        }}
        hint={at === steps.length - 1 ? "The bed is ready." : ""}
      >
        <h2>{steps[at]}</h2>
        <p>{longName}</p>
        <p>{longWord}</p>
        <Row>
          <ViewMenu
            label="Bed options"
            groups={[
              {
                kind: "onOff",
                heading: "Show",
                options: [
                  {
                    label: "Frost dates",
                    checked: asking,
                    onCheckedChange: setAsking,
                  },
                ],
              },
            ]}
          />
        </Row>
      </FullWindow>
    </>
  );
}

export function Frame() {
  const [sort, setSort] = useState("kind");
  const [weeds, setWeeds] = useState(true);
  const [compost, setCompost] = useState(false);
  const [state, setState] = useState<PageStateKind | "none">("view_only");
  const [theme, setTheme] = useState("sun");
  const viewMenu = (
    <ViewMenu
      current={sort === "kind" ? "By kind" : "By month"}
      groups={[
        {
          kind: "one",
          heading: "Group by",
          value: sort,
          onValueChange: setSort,
          options: [
            { value: "kind", label: "By kind" },
            { value: "month", label: "By month" },
          ],
        },
        {
          kind: "onOff",
          heading: "Also",
          options: [
            { label: "Weeds", checked: weeds, onCheckedChange: setWeeds },
            {
              label: "Compost",
              checked: compost,
              onCheckedChange: setCompost,
            },
          ],
        },
      ]}
    />
  );
  return (
    <div className={styles.sections}>
      <Section title="Sidebar">
        <Row>
          <Bar collapsed={false} />
          <Bar collapsed />
        </Row>
      </Section>
      <Section title="Logo">
        <Row>
          <Logo label="Full" />
          <Logo label="Mark" variant="mark" />
          <Logo label="Small" variant="small" />
        </Row>
      </Section>
      <Section title="Menu entries and groups">
        <Row>
          <SideMenu collapsed={false} />
          <SideMenu collapsed />
        </Row>
      </Section>
      <Section title="Switch, buttons and panel of the sidebar">
        <Row>
          <Allotment />
          <Allotment collapsed />
          <Mark text="NO" />
          <Mark text="SO" name="South" size="small" />
          <Mark text="MLN" tone="strong" />
        </Row>
      </Section>
      <Section title="Bars with a pace">
        <div className={local.block}>
          <PaceBar label="Well" used={0} valueText="0%" />
          <PaceBar
            label="Butt"
            note={longName}
            used={0.8}
            pace={0.6}
            valueText="80%"
            text="Empty before evening"
            tone="warn"
          />
          <PaceBar
            label="Can"
            used={1.4}
            pace={0.5}
            valueText="100%"
            text="Nothing left"
            tone="bad"
          />
          <PaceBar label={longWord} used={0.3} valueText="30%" small />
        </div>
      </Section>
      <Section title="Menu with 500 entries, and one">
        <div className={`${local.side} ${local.long}`}>
          <MenuGroup heading="Only one">
            <MenuEntry icon="home" label="Pond" />
          </MenuGroup>
          <MenuGroup heading="Every packet">
            {many.map((name) => (
              <MenuEntry key={name} icon="tickets" label={name} />
            ))}
          </MenuGroup>
        </div>
      </Section>
      <Section title="Page head">
        <PageHead
          title="Beds"
          count="14 beds · 4 are dry"
          text="Water what was sown. The hose reaches the first ten."
          back={{ label: "Shed", title: "Back to Shed", onClick: () => {} }}
          actions={
            <>
              {viewMenu}
              <Button variant="main">New bed</Button>
            </>
          }
        />
        <PageHead title={longName} count={longWord} text={longWord} />
        <PageHead title="Pond" back={{ onClick: () => {} }} />
      </Section>
      <Section title="Path">
        <Path
          steps={[
            { label: "Garden", onClick: () => {} },
            { label: "South side", href: "#south" },
            { label: "Bed 3" },
          ]}
          label="Where the bed is"
        />
        <Path steps={[{ label: "Garden" }]} label="Top" />
        <Path steps={[]} label="Nowhere" />
        <Path
          steps={[{ label: longName }, { label: longWord }]}
          label="Long names"
        />
        <div className={local.long}>
          <Path steps={many.map((label) => ({ label }))} label="All packets" />
        </div>
      </Section>
      <Section title="View menu">
        <Row>
          {viewMenu}
          <ViewMenu label="Nothing to pick" groups={[]} />
          <ViewMenu
            label="Packets"
            current={longName}
            groups={[
              {
                kind: "one",
                heading: "Packet",
                value: "Seed packet 1",
                onValueChange: () => {},
                options: many.map((name) => ({ value: name, label: name })),
              },
            ]}
          />
        </Row>
      </Section>
      <Section title="Full window">
        <Row>
          <Window />
        </Row>
      </Section>
      <Section title="Steps">
        <Steps
          label="From seed to plate"
          steps={["Dig", "Sow", "Water", longName, "Pick"]}
          current={2}
        />
      </Section>
      <Section title="Settings rows">
        <SettingsGroup heading="Greenhouse">
          <SettingsRow label="Light" text="Applies at once and stays so">
            <ViewSwitch
              label="Light"
              options={views(["sun", "shade", "lamp"])}
              value={theme}
              onValueChange={setTheme}
            />
          </SettingsRow>
          <SettingsRow
            label="Open the roof"
            text="Fresh air, when it is warm enough"
          >
            <Switch
              label="Open the roof"
              hideLabel
              checked={weeds}
              onCheckedChange={setWeeds}
            />
          </SettingsRow>
          <SettingsRow label={longName} text={longWord} />
          <SettingsRow
            label="Sprinkler"
            text="It is not connected"
            tone="warn"
            below="Turn it to the right until it clicks."
          >
            <Button>How to connect</Button>
          </SettingsRow>
          <SettingsRow label="Pump" text="It gave no water" tone="bad" />
        </SettingsGroup>
        <SettingsGroup>
          <SettingsRow label="One row alone" />
        </SettingsGroup>
        <SettingsGroup heading="Empty box" />
        <div className={local.long}>
          <SettingsGroup heading="All packets">
            {many.map((name) => (
              <SettingsRow key={name} label={name} />
            ))}
          </SettingsGroup>
        </div>
      </Section>
      <Section title="Text list">
        <TextList
          heading="Never water"
          text="These stay dry"
          lines={[
            { text: "cactus-*", fixed: "Always" },
            { text: "the very long name of a plant in the last row/**" },
          ]}
          emptyText="Nothing"
          addLabel="Add a plant"
          onAdd={(name) =>
            name === "fern" ? "A fern needs water." : undefined
          }
          onRemove={() => {}}
        />
        <TextList heading="Water daily" lines={[]} emptyText="Nothing yet" />
      </Section>
      <Section title="Page states">
        <Row>
          {[...kinds, "none" as const].map((kind) => (
            <Button
              key={kind}
              aria-pressed={state === kind}
              onClick={() => setState(kind)}
            >
              {kind}
            </Button>
          ))}
        </Row>
        <div className={local.block}>
          <PageState kind={state === "none" ? undefined : state}>
            <span>Three rows of carrots.</span>
          </PageState>
        </div>
        {kinds.map((kind) => (
          <div key={kind} className={local.block}>
            <PageState
              kind={kind}
              text="Rain is expected in the evening."
              action={
                kind === "loading" ? undefined : <Button>Look again</Button>
              }
            >
              <span>Onions and leeks.</span>
            </PageState>
          </div>
        ))}
        <PageState kind="error" title={longName} text={longWord} />
      </Section>
    </div>
  );
}
