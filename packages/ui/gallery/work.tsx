import { useState } from "react";
import {
  Button,
  CheckList,
  DecisionCard,
  type DecisionCardProps,
  type DecisionState,
  GateRow,
  type GateStep,
  HowTo,
  Link,
  LogLine,
  LogLines,
  Meter,
  MeterPart,
  NowCard,
  Offers,
  PartPill,
  PartProgress,
  PreviewBox,
  PreviewRows,
  PriceLimit,
  ReadyList,
  RunView,
  Signers,
  TextField,
  WorkStream,
} from "../src/index.ts";
import styles from "./gallery.module.css";
import { query, Section } from "./section.tsx";

const long =
  "Raspberrycanesandgooseberrybushesalongthesouthernwallofthewalledgarden";

const many = Array.from({ length: 500 }, (_, index) => index + 1);

const steps: GateStep[] = [
  { id: "a", label: "Soil", state: "done", word: "finished" },
  { id: "b", label: "Seeds", state: "now", word: "going on" },
  { id: "c", label: "Glass", state: "off", word: "left out" },
  { id: "d", label: "Harvest", state: "later", word: "still to come" },
];

const open = () => {};

const logged = Array.from(
  { length: Number(query.get("lines") ?? 200) },
  (_, index) => index + 1,
);

function LongLog() {
  const [shut, setShut] = useState(false);
  const [tenth, setTenth] = useState(false);
  const [follow, setFollow] = useState(false);
  const shown = tenth ? logged.filter((n) => n % 10 === 0) : logged;
  return (
    <>
      <Button onClick={() => setShut(!shut)}>Open or shut</Button>
      <Button onClick={() => setTenth(!tenth)}>Every tenth</Button>
      <Button aria-pressed={follow} onClick={() => setFollow(!follow)}>
        Follow
      </Button>
      <div style={{ display: "flex", flexDirection: "column", height: 320 }}>
        {!shut && (
          <LogLines
            label="Long log"
            keys={shown.map(String)}
            follow={follow}
            onFollowChange={setFollow}
            line={(index, row) => (
              <LogLine
                time="10:01"
                kind="Oven"
                text={`Loaf ${shown[index]}`}
                row={row}
              />
            )}
          />
        )}
      </div>
    </>
  );
}

const card: DecisionCardProps = {
  kind: "Planting",
  version: "v2",
  since: "waiting 28 min",
  steps,
  question: "Should the beans go in the long bed?",
  reason: "They climb the fence. The squash moves to the corner.",
  ready: [
    { id: "a", text: "The bed is dug" },
    { id: "b", text: "Seeds in the shed", reason: "one packet is missing" },
  ],
  signers: {
    people: [
      {
        id: "a",
        name: "Ada Field",
        role: "Grower",
        state: "signed",
        word: "signed 6 min ago",
      },
      { id: "b", name: "You", role: "Keeper", state: "waits", word: "not yet" },
      {
        id: "c",
        name: "Bo Reed",
        role: "Helper",
        state: "stoodIn",
        word: "signed for Cy",
      },
    ],
    summary: "2 of 3 signed",
    children: <Link href="#rules">Garden rules</Link>,
  },
  yes: {
    label: "Plant them",
    after: "The beans go in this afternoon.",
    onPress: open,
  },
  no: {
    label: "Change the plan",
    after: "The plan comes back with your note.",
    onPress: open,
  },
  more: [{ label: "Put it off", onSelect: open }],
};

function Live() {
  const [state, setState] = useState<DecisionState>({ kind: "open" });
  const [note, setNote] = useState("");
  const answer = (text: string) => () => {
    setState({ kind: "busy" });
    setTimeout(() => setState({ kind: "done", text }), 300);
  };
  return (
    <>
      <DecisionCard
        {...card}
        state={state}
        note={{ label: "Note for later", value: note, onValueChange: setNote }}
        {...(card.yes && {
          yes: { ...card.yes, onPress: answer("The beans are in.") },
        })}
        {...(card.no && {
          no: { ...card.no, onPress: answer("Sent to the planner.") },
        })}
      >
        <PreviewRows
          label="What goes where"
          open={{ label: "Open the map", onOpen: open }}
          rows={[
            {
              id: "a",
              label: "Long bed",
              value: "beans and poles",
              state: { tone: "good", word: "Ready" },
            },
          ]}
        />
      </DecisionCard>
      <Button onClick={() => setState({ kind: "open" })}>Ask again</Button>
    </>
  );
}

function Assumed() {
  const [said, setSaid] = useState<string>();
  return (
    <PreviewRows
      label="What the planner assumed"
      rows={[true, false].map((mine) => ({
        id: String(mine),
        label: mine ? "The shed stays where it is" : "The well is dry",
        choice: {
          options: [
            { value: "right", label: "Right" },
            { value: "wrong", label: "Not right" },
          ],
          value: mine ? said : "right",
          onChange: setSaid,
          disabled: !mine,
        },
      }))}
    />
  );
}

const states: [string, DecisionState][] = [
  ["busy", { kind: "busy" }],
  ["signed", { kind: "signed", text: "You signed. Still needed: Bo Reed." }],
  ["done", { kind: "done", text: "Planted on Monday." }],
  ["sent back", { kind: "sentBack", text: "The planner reads your note." }],
  [
    "stale",
    {
      kind: "stale",
      text: "The plan changed after this was asked.",
      changes: ["The bed is now shorter", "Two packets instead of three"],
      action: { label: "Read the new plan", onPress: open },
    },
  ],
  ["view", { kind: "view", text: "Only Bo Reed can decide this." }],
  ["offline", { kind: "offline", text: "Your answer can be given later." }],
];

export function Work() {
  const [limit, setLimit] = useState(45);
  return (
    <div className={styles.sections}>
      <Section title="Decision, open">
        <Live />
      </Section>
      {states.map(([name, state]) => (
        <Section key={name} title={`Decision, ${name}`}>
          <DecisionCard {...card} state={state} />
        </Section>
      ))}
      <Section title="Decision, long words">
        <DecisionCard
          {...card}
          kind={long}
          question={long}
          reason={long}
          ready={[{ id: "a", text: long, reason: long }]}
          signers={{
            people: [
              {
                id: "a",
                name: long,
                role: long,
                state: "waits",
                word: long,
              },
            ],
            summary: long,
          }}
          yes={{ label: long, after: long, onPress: open }}
          no={{ label: long, after: long, onPress: open }}
          offers={[{ id: "a", label: long, line: long, onChoose: open }]}
        />
      </Section>
      <Section title="Offers">
        <Offers
          offers={[
            "Water more",
            "Move the pots",
            "Leave it",
            "Ask a neighbour",
          ].map((label) => ({
            id: label,
            label,
            line: "Takes about an hour.",
            onChoose: open,
          }))}
        />
      </Section>
      <Section title="Gates">
        <GateRow steps={steps} />
      </Section>
      <Section title="Rows">
        <PreviewRows label="Empty shelf" rows={[]} />
        <PreviewRows
          label={long}
          footer={long}
          rows={[
            {
              id: "a",
              label: long,
              value: long,
              state: { tone: "warn", word: "Waits" },
              open: { label: "Look", onOpen: open },
            },
          ]}
        />
      </Section>
      <Section title="Rows with a choice">
        <Assumed />
        <PreviewBox label="What the planner asks" padded>
          <TextField label="How deep is the bed?" />
        </PreviewBox>
      </Section>
      <Section title="Ready, one and many">
        <ReadyList items={[{ id: "a", text: "The gate is shut" }]} />
        <ReadyList items={[]} />
        <Signers people={[]} />
      </Section>
      <Section title="Price">
        {[12, 38, 52].map((spent) => (
          <PriceLimit
            key={spent}
            time="about 2 hours"
            money={{
              estimate: "€25 to €35",
              limit,
              onLimitChange: setLimit,
              spent,
              unit: "€",
              format: (amount) => `€${amount}`,
            }}
          />
        ))}
        <PriceLimit
          money={{
            estimate: "€8",
            limit: 10,
            unit: "€",
            format: (amount) => `€${amount}`,
          }}
        />
      </Section>
      <Section title="Price, without money">
        <PriceLimit time="about 2 hours" />
        <PriceLimit />
      </Section>
      <Section title="Checks">
        <CheckList
          checks={(
            [
              ["neutral", "Not written"],
              ["info", "Written"],
              ["bad", "Failing"],
              ["good", "Passed"],
              ["warn", "Passed by hand"],
            ] as const
          ).map(([tone, word], index) => ({
            id: word,
            number: `${index + 1}`,
            text: index === 2 ? long : "The bread rises overnight",
            state: { tone, word },
            proof: { label: "Proof", onOpen: open },
          }))}
        />
        <CheckList
          label="Checks that open"
          headings={{
            number: "#",
            text: "Criterion",
            cells: ["Test", "Evidence"],
            state: "Status",
          }}
          checks={[false, true].map((shown) => ({
            id: `${shown}`,
            number: shown ? "AC2" : "AC1",
            text: shown ? long : "The bread rises overnight",
            state: { tone: "bad", word: "Failing" },
            source: "From the recipe: point 2",
            cells: ["The oven test", "Tried by a person"],
            details: {
              label: "Proof of",
              open: shown,
              onToggle: open,
              content: "The loaf stayed flat.",
            },
          }))}
        />
        <CheckList checks={[]} />
      </Section>
      <Section title="Many checks">
        <CheckList
          label="All jars"
          checks={many.map((n) => ({
            id: `${n}`,
            number: `${n}`,
            text: `Jar ${n} is sealed`,
            state: { tone: "good", word: "Sealed" },
          }))}
        />
      </Section>
      <Section title="Progress">
        <p>
          <PartPill
            name="Beds"
            done={2}
            total={6}
            state={{ tone: "bad", word: "Stuck" }}
          />{" "}
          <PartPill
            name="Paths"
            done={3}
            total={3}
            state={{ tone: "good", word: "Done" }}
          />{" "}
          <PartPill
            name="Ponds"
            done={1}
            total={4}
            busy
            state={{ tone: "good", word: "Working" }}
          />
        </p>
        <PartProgress
          name="Oven"
          done={2}
          total={6}
          countText="2 of 6"
          state={{ tone: "bad", word: "Stuck" }}
        >
          <span>Waits for flour.</span>
        </PartProgress>
        <PartProgress
          name="pantry-shelves"
          done={2}
          total={3}
          countText="2 of 3 merged"
          state={{ tone: "good", word: "Growing" }}
        />
        <PartProgress
          name={long}
          done={0}
          total={0}
          countText="0 of 0"
          state={{ tone: "neutral", word: "Waiting" }}
        />
      </Section>
      <Section title="Run">
        <RunView
          title="Knead the dough"
          state={{ tone: "good", word: "Working" }}
          line="In the small kitchen"
          actions={[
            { id: "a", label: "Pause", onPress: open },
            { id: "b", label: "Stop", onPress: open, danger: true },
          ]}
          facts={[
            { label: "Flour used", value: "400 g" },
            { label: long, value: long },
          ]}
          checkpoints={[
            { id: "a", time: "09:52", text: "Weighed the flour" },
            { id: "b", time: "10:04", text: long },
            {
              id: "c",
              time: "10:09",
              text: "Folding the dough",
              current: true,
            },
          ]}
        />
        <RunView
          title="Not begun"
          state={{ tone: "neutral", word: "Waiting" }}
          checkpoints={[]}
        />
      </Section>
      <Section title="Meter">
        <Meter
          value={3}
          most={12}
          text="3 of 12 beds"
          more="4 l an hour"
          label="Beds"
        >
          <MeterPart
            heading="In use"
            rows={[
              { name: "North", value: "2" },
              { name: long, value: "1" },
            ]}
            note="At most 12 at once."
          />
          <MeterPart heading="Water" note={long} />
        </Meter>
      </Section>
      <Section title="How to">
        <HowTo
          label="Connect the pump"
          steps={[
            { text: "Open the shed." },
            { text: "Say this.", command: "open --slowly\nthen wait" },
            { text: long, command: long },
          ]}
          onCopy={open}
        />
      </Section>
      <Section title="What it needs now">
        <NowCard
          kind="Late"
          icon="stale"
          tone="bad"
          title="Two loaves hold the basket up"
          text={long}
          aside="The baker decides"
          rows={[
            {
              id: "a",
              title: "Rye loaf",
              line: "Waits for the oven",
              action: <Button onClick={open}>Look</Button>,
            },
            { id: "b", title: long, line: long },
          ]}
          actions={
            <>
              <Button variant="main" onClick={open}>
                Move them
              </Button>
              <Button onClick={open}>Change the day</Button>
            </>
          }
        />
        <NowCard kind="Your turn" tone="you" title="Is it baked?" />
        <NowCard kind="Ready" icon="approve" tone="good" title="Take it out" />
        <NowCard kind="Baking" busy title="The oven is on" />
      </Section>
      <Section title="Work of an agent">
        <WorkStream
          label="Baking"
          now="Kneads the dough"
          items={[
            {
              key: "a",
              time: "09:52",
              kind: "did",
              text: "Weighed it in mind",
              detailsLabel: "In mind",
              details: "Rye needs more water than wheat.",
            },
            {
              key: "b",
              time: "09:53",
              kind: "said",
              text: "I take the **rye** flour first.",
            },
            {
              key: "c",
              time: "09:54",
              kind: "did",
              text: "Used the scale",
              code: "weigh flour",
              note: "Failed · 2 s",
              error: "Failed",
              details: `scale: empty\n${long}`,
            },
            {
              key: "d",
              time: "09:55",
              kind: "person",
              name: "Ada",
              text: "Use the small scale.",
              note: "Read",
            },
            { key: "e", time: "09:56", kind: "event", text: "Dough was saved" },
          ]}
        />
      </Section>
      <Section title="Log">
        <ul style={{ margin: 0, padding: 0 }}>
          <LogLine time="09:52" kind="Oven" text="Heating began" />
          <LogLine
            time="09:58"
            kind="Timer"
            text="The oven door stayed open"
            error="Failed"
            details={`door: open\nheat: 180\n${long}`}
          />
          <LogLine time="10:01" kind={long} text={long} details="ok" />
          <LogLine
            time="10:02"
            kind="Saved"
            text="First batch"
            mark="point"
            note="4 l an hour"
            code={`bake --long ${long}`}
            actions={<Button onClick={open}>See the loaf</Button>}
          />
          <LogLine time="10:03" kind="Break" text="Power was off" mark="gap" />
          <LogLine time="10:04" kind="Found" text="Here" mark="here" />
        </ul>
      </Section>
      <Section title="Long log">
        <LongLog />
      </Section>
    </div>
  );
}
