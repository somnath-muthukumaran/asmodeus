import { useState } from "react";
import {
  Avatar,
  Beside,
  BesideBlock,
  BesideRow,
  Button,
  ConfirmDialog,
  FigureChoice,
  Figures,
  NotSaved,
  PickMenu,
  SaveBar,
  Share,
  Table,
  ViewMenu,
} from "../src/index.ts";
import styles from "./gallery.module.css";
import { Row, Section } from "./section.tsx";

const names = [
  "Ada Moss",
  "Ben Okoro",
  "Cleo Park",
  "Dan Ruiz",
  "Eve Sand",
  "Fay Lind",
  "Gus Hart",
  "Hal Dune with the very long name from the other side of the valley",
];
const options = names.map((name) => ({
  value: name,
  label: name,
  note: "Gardener",
  start: <Avatar name={name} />,
}));

function Water() {
  const [period, setPeriod] = useState("week");
  return (
    <>
      <FigureChoice
        label="Period"
        value={period}
        onValueChange={setPeriod}
        options={[
          { value: "day", label: "Today", figure: "28 l", text: "Tuesday" },
          {
            value: "week",
            label: "This week",
            figure: "190 l",
            text: "Since Monday",
          },
        ]}
      />
      <Table
        caption="Water by bed"
        hideCaption
        columns={[
          { header: "Bed" },
          { header: "Share" },
          { header: "Litres", align: "end" },
        ]}
        rows={[
          {
            id: "1",
            cells: ["North bed", <Share key="s" value={0.996} />, "189"],
          },
          { id: "2", cells: ["Herbs", <Share key="s" value={0.004} />, "1"] },
        ]}
        foot={["Everything", "", "190"]}
      />
    </>
  );
}

export function Shared() {
  const [ask, setAsk] = useState<"plain" | "busy" | "error">();
  const [owner, setOwner] = useState("Ada Moss");
  const [sand, setSand] = useState(true);
  const [technical, setTechnical] = useState(false);

  return (
    <>
      <Section title="Question that stays">
        <Row>
          <Button onClick={() => setAsk("plain")}>Ask</Button>
          <Button onClick={() => setAsk("busy")}>Busy, two seconds</Button>
          <Button onClick={() => setAsk("error")}>With an error</Button>
        </Row>
        <ConfirmDialog
          open={ask !== undefined}
          stays
          busy={ask === "busy"}
          error={ask === "error" ? "The server does not answer." : undefined}
          title="Clear the bed?"
          description="All plants in it are pulled out."
          confirmLabel="Clear the bed"
          danger
          onOpenChange={(open) => {
            if (!open) setAsk(undefined);
          }}
          onConfirm={() => {
            setAsk("busy");
            setTimeout(() => setAsk(undefined), 2000);
          }}
        />
      </Section>
      <Section title="View menu with counts">
        <Row>
          <ViewMenu
            current="By bed, 1 filter"
            onClear={sand ? () => setSand(false) : undefined}
            toggle={{
              label: "Technical details",
              note: "remembered for you",
              checked: technical,
              onCheckedChange: setTechnical,
            }}
            groups={[
              {
                kind: "onOff",
                heading: "Soil",
                options: [
                  {
                    label: "Sand",
                    checked: sand,
                    count: 4,
                    onCheckedChange: setSand,
                  },
                  {
                    label: "Clay",
                    checked: false,
                    count: 0,
                    onCheckedChange: () => {},
                  },
                ],
              },
            ]}
          />
        </Row>
      </Section>
      <Section title="Pick from a list">
        <Row>
          <PickMenu
            trigger={<Button variant="quiet">Owner {owner}</Button>}
            title="Owner of BED-1"
            value={owner}
            onPick={setOwner}
            options={options}
            filterLabel="Find a person"
          />
          <PickMenu
            trigger={<Button variant="quiet">Few: {owner}</Button>}
            title="Owner of BED-2"
            value={owner}
            onPick={setOwner}
            options={options.slice(0, 3)}
          />
          <PickMenu
            trigger={<Button variant="quiet">With long notes</Button>}
            title="Watering"
            value="can"
            onPick={() => {}}
            options={[
              {
                value: "can",
                label: "Can",
                note: "You walk along the beds. Nothing runs by itself",
              },
              {
                value: "hose",
                label: "Sprinkler",
                note: "Runs every morning. It stops when it rains",
              },
            ]}
          />
        </Row>
      </Section>
      <Section title="A change that did not arrive">
        <NotSaved onRetry={() => {}} />
        <NotSaved onRetry={() => {}} busy />
      </Section>
      <Section title="Changes that are not saved yet">
        <SaveBar
          title="Unsaved changes to the greenhouse"
          text="They count from the next morning."
        >
          <Button>Discard</Button>
          <Button variant="main">Save</Button>
        </SaveBar>
        <SaveBar
          title="Unsaved changes to the pond"
          text="A pond without water has no fish."
          tone="bad"
        >
          <Button>Discard</Button>
          <Button variant="main" disabled>
            Save
          </Button>
        </SaveBar>
      </Section>
      <Section title="Figures">
        <Figures
          label="The garden this week"
          figures={[
            { value: "9", text: "beds with seeds" },
            { value: "about 28 l", text: "of water a day", tone: "good" },
            { value: "2.6 h", text: "of work, with the paths and the hedge" },
            {
              value: "3",
              text: "beds are dry",
              note: "Nobody was there since Monday",
              tone: "warn",
              onClick: () => {},
            },
            { value: "1", text: "snail", tone: "bad" },
          ]}
        />
      </Section>
      <Section title="Figures to choose from">
        <Water />
      </Section>
      <Section title="Beside a page">
        <Row>
          <Beside label="Full">
            <BesideBlock heading="People">
              <BesideRow
                start={<Avatar name="Ada Moss" />}
                title="Ada Moss"
                end="Owner"
              />
            </BesideBlock>
            <BesideBlock
              heading="Recent"
              foot={<Button variant="quiet">Show more</Button>}
            >
              <BesideRow title={names.at(-1)} note="Ben Okoro · 2 h ago" />
              <BesideRow card title="In a box" note="It has no dot" />
            </BesideBlock>
          </Beside>
          <Beside label="Empty">
            <BesideBlock heading="People" empty="No people yet." />
            <BesideBlock heading="Linked" empty="Nothing is linked." />
          </Beside>
        </Row>
      </Section>
      <p className={styles.row}>
        Loading, empty, no match, error, view only and offline are on the page
        “Frame”.
      </p>
    </>
  );
}
