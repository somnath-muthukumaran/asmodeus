import { useState } from "react";
import {
  Board,
  type BoardColumn,
  Button,
  ChatRows,
  CompareTable,
  CoverGrid,
  EntryCards,
  FilterConditions,
  type FilterConditionsCondition,
  type FilterConditionsField,
  Fold,
  History,
  LevelTable,
  LoadMore,
  Mark,
  NoticeLink,
  PinnedScreen,
  PlaceList,
  RowList,
  type RowListGroup,
  ScreenPictures,
  type ScreenText,
  ScreenTexts,
  TodoRows,
  Tree,
  type TreeNode,
  WorkGraph,
} from "../src/index.ts";
import styles from "./lists.module.css";
import { Section } from "./section.tsx";

const long =
  "Turn the compost heap behind the old greenhouse before the first frost arrives, and write down how warm it was Donaudampfschifffahrtsgesellschaftskapitaensmuetze";

const many = <T,>(count: number, make: (index: number) => T) =>
  Array.from({ length: count }, (_, index) => make(index));

const shed =
  "<style>body { margin: 40px; font: 28px sans-serif } b { color: rgb(200, 0, 0) }</style><h1 style='letter-spacing: 4px'>The shed</h1><p>Open <b>daily</b></p><p>Closed <b>daily</b></p><script>document.body.remove()</script>";

function Keys() {
  const [boxes, setBoxes] = useState<Record<string, string>>({});
  const three = [
    { value: "off", label: "Off", strength: "none" as const, note: long },
    { value: "view", label: "Look", strength: "some" as const },
    { value: "edit", label: "Plant", strength: "full" as const },
  ];
  const two = [
    { value: "off", label: "Off", strength: "none" as const },
    { value: "on", label: "On", strength: "full" as const },
  ];
  const cells = (row: string, start: string) =>
    ["ann", "bo", "cy"].map((who) => {
      const value = boxes[`${row} ${who}`] ?? start;
      return { value, changed: value !== start, disabled: who === "cy" };
    });
  return (
    <LevelTable
      label="Who has which key"
      titleHeader="Key"
      columns={[
        { id: "ann", name: "Ann", action: "Reset 2" },
        { id: "bo", name: "Bo" },
        { id: "cy", name: "Cy" },
      ]}
      groups={[
        {
          id: "garden",
          title: "Garden",
          note: "Plant: also changes the beds of others.",
          rows: [
            {
              id: "beds",
              name: "Beds",
              note: long,
              levels: three,
              cells: cells("beds", "view"),
            },
            {
              id: "gate",
              name: "Open the gate",
              levels: two,
              cells: cells("gate", "off"),
            },
          ],
        },
      ]}
      onChange={(row, column, value) =>
        setBoxes({ ...boxes, [`${row} ${column}`]: value })
      }
    />
  );
}

function Graph() {
  const [current, setCurrent] = useState<string>();
  return (
    <WorkGraph
      label="The garden in spring"
      current={current}
      onSelect={setCurrent}
      columns={[
        {
          title: "Step 1",
          boxes: [
            {
              id: "soil",
              name: "Soil",
              note: "Fixed",
              base: true,
              tone: "info",
            },
          ],
        },
        {
          title: "Step 2",
          boxes: [
            { id: "dig", name: "Dig the bed", note: "Done", tone: "good" },
            {
              id: "fence",
              name: "Mend the fence",
              note: "Stuck",
              tone: "bad",
              code: "F2",
            },
            {
              id: "water",
              name: "Lay the pipes",
              note: "Working",
              working: true,
            },
          ],
        },
        {
          title: "Step 3",
          boxes: [
            {
              id: "sow",
              name: long,
              note: `Waits for ${long}`,
              idle: true,
              code: "S1",
            },
          ],
        },
      ]}
      lines={[
        { from: "soil", to: "dig" },
        { from: "soil", to: "fence" },
        { from: "soil", to: "water" },
        { from: "dig", to: "sow" },
        { from: "fence", to: "sow", bad: true },
      ]}
    />
  );
}

function Texts() {
  const [html, setHtml] = useState(shed);
  const [chosen, setChosen] = useState<ScreenText>();
  const [said, setSaid] = useState("");
  return (
    <>
      <ScreenTexts
        label="The shed"
        html={html}
        height={400}
        changed={[{ text: "daily", nth: 1 }]}
        chosen={chosen}
        onChoose={setChosen}
        onChange={(one, after) => setHtml(html.replace(one.text, after))}
        onPoint={(one) => setSaid(`About ${one.text}`)}
      />
      <p role="status">{said}</p>
    </>
  );
}

const columns = [
  { header: "State", width: "minmax(0, 9rem)" },
  { header: "Helpers", width: "minmax(0, 14rem)" },
  { header: "Hours", width: "4rem", align: "end" as const },
];

function Letters({ count }: { count: number }) {
  const [current, setCurrent] = useState<string>();
  return (
    <EntryCards
      label={count ? "All garden letters" : "Garden letters"}
      current={current}
      onOpen={setCurrent}
      groups={[
        {
          id: "you",
          title: "To answer",
          tone: "you",
          cards: [
            {
              id: "well",
              kind: "Question",
              icon: "inbox",
              age: "3 h",
              title: "May the well be opened?",
              text: "The pump needs a new seal before that.",
              status: { tone: "you", word: "Asked" },
              mark: { text: "WE", name: "Well house" },
              number: "G-20",
              item: "Well house",
              waiting: true,
            },
            {
              id: "long",
              kind: long,
              age: "2 days",
              title: long,
              text: [
                { text: "Two things at once", waiting: true },
                { text: long },
              ],
              status: { tone: "info", word: "Under glass" },
              number: "G-21",
              item: long,
              waiting: true,
            },
          ],
        },
        {
          id: "news",
          title: "News",
          tone: "bad",
          note: "2 digging",
          cards: [
            {
              id: "dig",
              kind: "Digging",
              busy: true,
              title: "North beds",
              text: "Half of it is done.",
              quiet: true,
            },
            ...many(count, (index) => ({
              id: `letter-${index}`,
              kind: "Letter",
              title: `Letter ${index + 1}`,
            })),
          ],
        },
      ]}
    />
  );
}

const groups: RowListGroup[] = [
  {
    id: "spring",
    title: "Spring work",
    line: "starts in March · 3 jobs",
    flags: [
      { tone: "bad", word: "Behind plan" },
      { tone: "you", word: "One for you" },
    ],
    progress: {
      label: "Done",
      value: 7,
      max: 16,
      valueText: "7 of 16 hours",
    },
    action: <Button>Open the season</Button>,
    note: "From the winter plan, plus a few late ideas",
    rows: [
      {
        id: "beds",
        number: "G-12",
        title: "Raise the north beds",
        flags: [{ tone: "you", word: "Waits for your yes" }],
        cells: ["Being dug", <Button key="a">Ask for help</Button>, "4"],
      },
      {
        id: "hose",
        number: "G-13",
        title: "Mend the long hose",
        note: "Also the tap beside the shed",
        cells: ["Ready", "Two neighbours", "1"],
      },
      { id: "long", number: "G-14", title: long, cells: [long, long, "12"] },
    ],
  },
  {
    id: "autumn",
    title: "Autumn work",
    line: "one job",
    rows: [
      {
        id: "leaves",
        title: "Rake the leaves",
        cells: ["Later", "Nobody yet", "2"],
      },
    ],
  },
  {
    id: "bare",
    title: "Winter work",
    empty: "No jobs are planned for winter.",
    rows: [],
  },
];

const atWork: RowListGroup[] = [
  {
    id: "look",
    title: "Needs a look",
    tone: "bad",
    rows: [
      {
        id: "roof",
        title: "Glass roof",
        lead: <Mark text="GR" size="large" colour="olive" />,
        aside: "G-20 · Greenhouse · The big one",
        status: { word: "A pane is broken", tone: "bad" },
        marked: true,
        cells: ["Two helpers", "for 3 h"],
      },
      {
        id: "long",
        title: long,
        lead: <Mark text="LO" size="large" colour="violet" />,
        aside: long,
        status: { word: long, tone: "warn" },
        marked: true,
        cells: [long, "for 2 h"],
      },
    ],
  },
  {
    id: "now",
    title: "Being done",
    tone: "good",
    rows: [
      {
        id: "path",
        title: "New path",
        lead: <Mark text="PA" size="large" colour="blue" />,
        aside: "G-21 · Garden",
        status: { word: "Laying the stones", tone: "quiet", busy: true },
        cells: ["One helper", "20 min"],
      },
    ],
  },
  {
    id: "done",
    title: "Done",
    tone: "quiet",
    empty: "Nothing was done yet.",
    rows: [],
  },
];

const lots: RowListGroup[] = [
  {
    id: "all",
    title: "Every seed packet",
    rows: many(500, (i) => ({
      id: `seed-${i}`,
      number: `S-${i + 1}`,
      title: `Seed packet number ${i + 1}`,
      cells: ["In the box", "Nobody yet", "1"],
    })),
  },
];

const board: BoardColumn[] = [
  {
    id: "idea",
    title: "Thought of",
    empty: "No thoughts so far.",
    cards: [
      {
        id: "herbs",
        number: "G-20",
        tag: "Yard",
        title: "A spiral bed for herbs",
        avatar: { name: "Robin Field" },
        line: { text: "New · three days ago" },
        actions: (
          <>
            <Button variant="quiet">Not this year</Button>
            <Button>Look into it</Button>
          </>
        ),
      },
      { id: "long-card", number: "G-21", title: long, line: { text: long } },
    ],
  },
  {
    id: "plan",
    title: "Being planned",
    tone: "info",
    empty: "No plans right now.",
    cards: [
      {
        id: "pond",
        number: "G-22",
        title: "A small pond for frogs",
        avatar: { name: "Sam Hill" },
        line: { text: "Your answer is needed: how deep", waiting: true },
        flags: [{ tone: "warn", word: "Digging in the way", hint: true }],
        progress: { label: "Yes from", value: 1, max: 3, valueText: "1 of 3" },
      },
    ],
  },
  { id: "buy", title: "Buying", empty: "The cart is empty.", cards: [] },
  {
    id: "dig",
    title: "Digging",
    tone: "warn",
    empty: "No spade in use.",
    cards: many(8, (i) => ({
      id: `dig-${i}`,
      title: `Hole for tree ${i + 1}`,
    })),
  },
  {
    id: "done",
    title: "Finished",
    tone: "good",
    empty: "No harvest so far.",
    cards: [{ id: "bench", title: "Paint the bench" }],
  },
];

const tree: TreeNode[] = [
  {
    id: "garden",
    label: "Garden",
    icon: "knowledge",
    children: [
      {
        id: "veg",
        label: "Vegetables",
        count: { all: 12, look: 1, said: "12 beds, 1 needs a look" },
        children: [
          { id: "leek", label: "Leeks", word: "Growing", tone: "good" },
          { id: "bean", label: "Beans", word: "Thirsty", tone: "warn" },
          { id: "pea", label: "Peas", note: "…needs a stick to climb on…" },
        ],
      },
      { id: "long-leaf", label: long, word: "Old", tone: "neutral" },
    ],
  },
  { id: "shed", label: "Shed", children: [] },
  { id: "rules", label: "House rules for the gate" },
];

const pots = [
  { id: "clay", name: "Clay pot" },
  { id: "wood", name: "Wooden box" },
  { id: "tin", name: "Tin bucket" },
  { id: "bag", name: "Cloth bag" },
  { id: "tyre", name: "Old tyre" },
  { id: "bath", name: "Iron bathtub" },
];

const traits = [
  {
    title: "Care",
    rows: [
      {
        id: "water",
        name: "Water in summer",
        cells: [
          "Every day",
          "Twice a week",
          "Every day",
          "Often",
          "Rarely",
          long,
        ],
      },
      {
        id: "frost",
        name: "Stands the frost",
        cells: ["No", "Yes", "Yes", "No", "Yes", "Yes"],
      },
    ],
  },
  {
    title: "Cost",
    rows: [
      {
        id: "price",
        name: "Price",
        cells: [
          "about 12",
          "about 20",
          "about 6",
          <Button key="ask">Ask the shop</Button>,
          "free",
          "about 40",
        ],
      },
    ],
  },
];

const beasts = [
  { id: "net", name: "Fine net" },
  { id: "fence", name: "Low fence" },
  { id: "copper", name: "Copper tape" },
  { id: "bell", name: "Wind bell" },
];

const harms = [
  { id: "birds", name: "Birds take the berries", by: ["net"] },
  { id: "snails", name: "Snails eat the lettuce", by: ["copper", "fence"] },
  { id: "rabbits", name: "Rabbits dig under the beans", by: ["fence"] },
  { id: "moles", name: "Moles under the lawn", by: [] },
];

const fields: FilterConditionsField[] = [
  {
    id: "bed",
    label: "Bed",
    operators: [
      { id: "is", label: "is" },
      { id: "not", label: "is not" },
    ],
    values: [
      { id: "north", label: "North side" },
      { id: "south", label: "South side" },
    ],
  },
  {
    id: "name",
    label: "Plant name",
    operators: [{ id: "has", label: "contains" }],
  },
];

function Filters({
  start,
  readOnly = false,
}: {
  start: FilterConditionsCondition[];
  readOnly?: boolean;
}) {
  const [conditions, setConditions] = useState(start);
  return (
    <FilterConditions
      label={readOnly ? "Filters to read" : "Filters to change"}
      fields={fields}
      conditions={conditions}
      onChange={setConditions}
      readOnly={readOnly}
    />
  );
}

function More({ start, error }: { start: number; error?: string }) {
  const [shown, setShown] = useState(start);
  const [busy, setBusy] = useState(false);
  return (
    <LoadMore
      shown={shown}
      total={60}
      busy={busy}
      {...(error && { error })}
      onLoadMore={() => {
        setBusy(true);
        setTimeout(() => {
          setShown((value) => Math.min(60, value + 25));
          setBusy(false);
        }, 300);
      }}
    />
  );
}

export function Lists() {
  const [opened, setOpened] = useState("");
  const [current, setCurrent] = useState("leek");
  return (
    <>
      <p role="status">{opened && `Opened ${opened}`}</p>

      <Section title="Row list">
        <RowList
          label="Garden jobs"
          titleHeader="Job"
          columns={columns}
          groups={groups}
          defaultFolded={["autumn"]}
          current={opened}
          onOpen={setOpened}
        />
      </Section>

      <Section title="Row list of work, without heads">
        <RowList
          label="Work now"
          columns={[
            { header: "Helpers", width: "minmax(0, 12rem)" },
            { header: "Time", width: "5rem", align: "end" },
          ]}
          groups={atWork}
          onOpen={setOpened}
        />
      </Section>

      <Section title="Flat row list">
        <RowList
          label="Ways of watering"
          titleHeader="Way"
          columns={columns}
          groups={[
            {
              id: "ways",
              rows: [
                {
                  id: "can",
                  title: "Watering can",
                  note: "For the pots by the door",
                  cells: ["In use", "Anyone", "1"],
                },
                {
                  id: "drip",
                  title: "Drip line",
                  cells: ["Being laid", "Two neighbours", "3"],
                },
              ],
            },
          ]}
          onOpen={setOpened}
        />
        <RowList
          label="Empty ways"
          titleHeader="Way"
          groups={[
            { id: "none", empty: "Not one way has been noted.", rows: [] },
          ]}
          onOpen={setOpened}
        />
      </Section>

      <Section title="Row list with no group">
        <RowList
          label="Empty jobs"
          titleHeader="Job"
          groups={[]}
          onOpen={setOpened}
          empty="Your garden list is blank."
        />
      </Section>

      <Section title="Row list with 500 rows">
        <div className={styles.scroll}>
          <RowList
            label="Seed packets"
            titleHeader="Packet"
            columns={columns}
            groups={lots}
            onOpen={setOpened}
          />
        </div>
      </Section>

      <Section title="Board">
        <div className={styles.board}>
          <Board label="Garden plans" columns={board} onOpen={setOpened} />
        </div>
      </Section>

      <Section title="Board in lanes">
        <div className={styles.board}>
          <Board
            label="Garden plans by bed"
            onOpen={setOpened}
            lanes={[
              {
                id: "0",
                title: "North bed",
                line: "for spring",
                flags: [{ tone: "bad", word: "2 days late" }],
                action: <Button>Open the bed</Button>,
              },
              { id: "1", title: "South bed" },
            ]}
            columns={board.map((column) => ({
              ...column,
              cards: column.cards.map((card, at) => ({
                ...card,
                lane: `${at % 2}`,
              })),
            }))}
          />
        </div>
      </Section>

      <Section title="Board with 500 cards">
        <div className={styles.board}>
          <Board
            label="Bulbs"
            onOpen={setOpened}
            columns={[
              {
                id: "bulbs",
                title: "Bulbs to plant",
                empty: "No bulbs left.",
                cards: many(500, (i) => ({
                  id: `bulb-${i}`,
                  title: `Bulb number ${i + 1}`,
                })),
              },
            ]}
          />
        </div>
      </Section>

      <Section title="Cards in groups">
        <Letters count={0} />
      </Section>
      <Section title="500 cards in groups">
        <div className={styles.scroll}>
          <Letters count={500} />
        </div>
      </Section>
      <Section title="History">
        <History
          days={[
            {
              id: "today",
              heading: "Today, 5 May",
              rows: [
                {
                  id: "a",
                  person: "Ada Moss",
                  who: "Ada Moss",
                  text: "moved the pond",
                  place: "North bed",
                  time: "09:40",
                  content: "It was too close to the fence.",
                },
                {
                  id: "b",
                  person: "Ben Okoro",
                  who: "You",
                  text: long,
                  place: "Garden",
                  time: "08:05",
                  content: "Nothing more to say.",
                },
              ],
            },
          ]}
        />
      </Section>
      <Section title="Fold">
        <Fold
          title="Tools in the shed"
          count={{ count: 3, label: "3 tools" }}
          line="last counted in May"
          defaultOpen
        >
          Spade, rake and a watering can.
        </Fold>
        <Fold title="Broken tools">A fork without a handle.</Fold>
        <Fold
          title={long}
          count={{ count: 1, label: "1 waits for you", waiting: true }}
        >
          Gloves.
        </Fold>
      </Section>

      <Section title="Todo rows">
        <TodoRows
          label="This morning"
          actions={<Button variant="quiet">Hide</Button>}
          rows={[
            {
              id: "a",
              title: "Water the leeks",
              line: "Bed 4",
              done: true,
              doneAction: <Button variant="quiet">Open again</Button>,
            },
            {
              id: "b",
              title: "Rake the path",
              line: "It takes ten minutes",
              done: false,
              action: <Button variant="main">Begin</Button>,
              more: { label: "How to do it", content: <p>{long}</p> },
            },
            { id: "c", title: long, line: long, done: false },
          ]}
        />
      </Section>

      <Section title="Tree">
        <div className={styles.narrow}>
          <Tree
            label="Places"
            nodes={tree}
            current={current}
            defaultOpen={["garden", "veg"]}
            onSelect={setCurrent}
          />
          <Tree
            label="No places"
            nodes={[]}
            onSelect={setCurrent}
            empty="No place has been named."
          />
        </div>
      </Section>

      <Section title="Work graph">
        <Graph />
      </Section>

      <Section title="Place list">
        <div className={styles.middle}>
          <PlaceList
            title="Today"
            places={[
              {
                id: "garden",
                name: "Garden",
                places: [{ id: "beds", name: "Beds" }],
              },
              { id: "shed", name: "Shed" },
            ]}
          />
          <PlaceList
            title="Next spring"
            current="pond"
            onComment={() => {}}
            places={[
              {
                id: "garden",
                name: "Garden",
                places: [
                  {
                    id: "beds",
                    name: "Beds",
                    note: long,
                    flag: { tone: "warn", word: "Changed" },
                    comments: 12,
                    places: [
                      {
                        id: "pond",
                        name: "Pond between the beds",
                        note: "Frogs eat the snails",
                        flag: { tone: "good", word: "New" },
                        more: "Two people dig here",
                      },
                    ],
                  },
                ],
              },
              { id: "shed", name: "Shed" },
            ]}
          />
          <PlaceList
            title="An empty plot"
            places={[]}
            empty="Nothing grows here yet."
          />
        </div>
      </Section>

      <Section title="Screen pictures">
        <div className={styles.narrow}>
          <PinnedScreen
            label="The door"
            address="about:blank"
            height={400}
            pins={[
              { id: "a", sign: "1", label: "Note 1", x: 300, y: 120 },
              {
                id: "b",
                sign: "2",
                label: "Note 2, done",
                x: 900,
                y: 260,
                quiet: true,
              },
            ]}
            chosen={current}
            onChoose={setCurrent}
          />
          <Texts />
          <PinnedScreen label="The roof" height={300} empty="No drawing" />
          <ScreenPictures
            label="Drawings of the shed"
            empty="No drawing"
            onOpen={setCurrent}
            pictures={[
              {
                id: "door",
                name: "The door",
                address: "about:blank",
                state: { tone: "good", word: "Agreed" },
              },
              {
                id: "roof",
                name: "A roof with a very long name",
                state: { tone: "warn", word: "Waits" },
              },
              {
                id: "wall",
                name: "Wall",
                state: { tone: "bad", word: "Wrong" },
              },
              {
                id: "floor",
                name: "Floor",
                state: { tone: "quiet", word: "Not begun" },
              },
            ]}
          />
        </div>
      </Section>

      <Section title="Tree with 500 entries">
        <div className={`${styles.narrow} ${styles.scroll}`}>
          <Tree
            label="All plants"
            onSelect={setCurrent}
            nodes={many(500, (i) => ({
              id: `plant-${i}`,
              label: `Plant number ${i + 1}`,
            }))}
          />
        </div>
      </Section>

      <Section title="Compare table">
        <div className={styles.middle}>
          <CompareTable
            label="Planters side by side"
            options={pots}
            chosen="wood"
            groups={traits}
          />
        </div>
        <CompareTable
          label="One planter"
          options={pots.slice(0, 1)}
          groups={[{ rows: [{ id: "a", name: "Colour", cells: ["Red"] }] }]}
        />
        <CompareTable label="No planters" options={[]} groups={[]} />
        <CompareTable
          label="Planters with many traits"
          options={pots.slice(0, 3)}
          groups={[
            {
              rows: many(500, (i) => ({
                id: `trait-${i}`,
                name: `Trait number ${i + 1}`,
                cells: ["Yes", "No", "Yes"],
              })),
            },
          ]}
        />
      </Section>

      <Section title="Cover grid">
        <CoverGrid
          label="What keeps animals off"
          pointsHeader="Trouble"
          points={harms}
          items={beasts}
        />
        <CoverGrid
          label="One trouble"
          pointsHeader="Trouble"
          points={harms.slice(0, 1)}
          items={beasts.slice(0, 1)}
        />
        <CoverGrid
          label="No trouble"
          pointsHeader="Trouble"
          points={[]}
          items={[]}
        />
        <CoverGrid
          label="Troubles without end"
          pointsHeader="Trouble"
          items={beasts}
          points={many(500, (i) => ({
            id: `harm-${i}`,
            name: i ? `Trouble number ${i + 1}` : long,
            by: i % 3 ? ["net"] : [],
          }))}
        />
      </Section>

      <Section title="Chats">
        <NoticeLink onPress={() => {}}>2 letters wait at the gate</NoticeLink>
        <ChatRows
          label="Garden talks"
          rows={[
            {
              id: "a",
              title: "Where do the beans go?",
              line: "The planner draws the long bed",
              when: "now",
              busy: true,
              onOpen: () => {},
            },
            {
              id: "b",
              title: long,
              line: long,
              when: "yesterday",
              icon: "search",
              onOpen: () => {},
              remove: { label: "Delete the talk", onPress: () => {} },
            },
          ]}
        />
        <ChatRows label="No talks" rows={[]} empty="No talks yet." />
      </Section>

      <Section title="Table of levels">
        <Keys />
      </Section>

      <Section title="Filter conditions">
        <Filters start={[]} />
        <Filters
          start={[
            { field: "bed", operator: "is", value: "south" },
            { field: "name", operator: "has", value: "mint" },
          ]}
        />
        <Filters
          readOnly
          start={[{ field: "bed", operator: "not", value: "north" }]}
        />
        <Filters readOnly start={[]} />
      </Section>

      <Section title="More entries">
        <More start={10} />
        <More start={20} error="The shelf could not be read." />
        <LoadMore shown={25} total={60} busy onLoadMore={() => {}} />
        <LoadMore shown={1} total={1} onLoadMore={() => {}} />
        <LoadMore shown={0} total={0} onLoadMore={() => {}} />
      </Section>
    </>
  );
}
