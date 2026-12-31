import { useState } from "react";
import { controlPaths, iconPaths } from "../src/icon/paths.ts";
import {
  Avatar,
  Button,
  Checkbox,
  Chip,
  Choice,
  ConfirmDialog,
  Count,
  Dialog,
  EmptyState,
  Flag,
  Icon,
  IconButton,
  type IconName,
  KeyLine,
  Link,
  Loading,
  Menu,
  NumberField,
  Progress,
  SearchField,
  SidePanel,
  Status,
  Switch,
  Table,
  Tabs,
  TextArea,
  TextField,
  Toast,
  type Tone,
  Tooltip,
  ViewSwitch,
} from "../src/index.ts";
import styles from "./gallery.module.css";
import { query, Row, Section, views } from "./section.tsx";

const tones: [Tone, string][] = [
  ["neutral", "Waiting"],
  ["info", "Working"],
  ["good", "Done"],
  ["warn", "Paused"],
  ["bad", "Failed"],
  ["you", "Needs you"],
];

export function Controls() {
  const [dialog, setDialog] = useState(query.get("show") === "dialog");
  const [confirm, setConfirm] = useState(query.get("show") === "confirm");
  const [panel, setPanel] = useState(query.get("show") === "panel");
  const [toast, setToast] = useState(
    query.get("show") === "toast" ? "The note was moved." : undefined,
  );
  const [name, setName] = useState("Spring cleaning");
  const [search, setSearch] = useState("lamp");
  const [places, setPlaces] = useState(3);
  const [checked, setChecked] = useState(true);
  const [on, setOn] = useState(false);
  const [pace, setPace] = useState("steady");
  const [view, setView] = useState("list");

  const paces = [
    {
      value: "steady",
      label: "Steady",
      lines: ["One thing after the other.", "Easy to follow."],
    },
    { value: "quick", label: "Quick", lines: ["Several things at once."] },
    { value: "off", label: "Not available", disabled: true },
  ];
  const nothing = () => {};

  return (
    <>
      <div className={styles.sections}>
        <Section title="Buttons">
          <Row>
            <Button variant="main">Save</Button>
            <Button>Cancel</Button>
            <Button variant="quiet">Skip</Button>
            <Button variant="danger">Delete</Button>
          </Row>
          <Row>
            <Button variant="main" busy>
              Saving
            </Button>
            <Button busy>Checking</Button>
            <Button variant="main" disabled>
              Send
            </Button>
            <Button disabled>Offline</Button>
          </Row>
          <Row>
            <Tooltip content="Close this">
              <IconButton icon="close" label="Close" />
            </Tooltip>
            <IconButton icon="settings" label="Settings" />
            <IconButton icon="plus" label="Add" disabled />
            <Link href="#top">Show all notes</Link>
            <Menu
              trigger={<Button>More</Button>}
              items={[
                { label: "Rename", icon: "shaping", onSelect: nothing },
                {
                  label: "Copy",
                  note: "Makes a second one",
                  onSelect: nothing,
                },
                { label: "Move", disabled: true, onSelect: nothing },
                { label: "Delete", danger: true, onSelect: nothing },
              ]}
            />
            <Menu
              trigger={<Button>In groups</Button>}
              items={[
                { label: "One", group: "Near", onSelect: nothing },
                { label: "Two", group: "Near", onSelect: nothing },
                { label: "Three", group: "Far away", onSelect: nothing },
              ]}
            />
          </Row>
        </Section>

        <Section title="Open and close">
          <Row>
            <Button onClick={() => setDialog(true)}>Dialog</Button>
            <Button onClick={() => setConfirm(true)}>Question</Button>
            <Button onClick={() => setPanel(true)}>Side panel</Button>
            <Button onClick={() => setToast("The note was moved.")}>
              Message
            </Button>
          </Row>
          <KeyLine
            keys={[
              { key: "⌘K", does: "Search" },
              { key: "Esc", does: "Close" },
              { key: "F8", does: "Go to the message" },
            ]}
          />
        </Section>

        <Section title="Fields">
          <TextField
            label="Name"
            hint="Others see this."
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
          <TextField
            label="Address"
            error="This address is already taken."
            defaultValue="garden"
          />
          <TextField label="Fixed" readOnly value="Only to read" />
          <TextField label="Disabled" disabled placeholder="Not now" />
          <TextArea
            label="Notes"
            placeholder="Write something"
            hint="Not saved yet."
          />
          <TextArea
            label="A recipe as code"
            code
            defaultValue={"jar.fill(brine);\njar.close({ tight: true });"}
          />
          <SearchField
            label="Search notes"
            value={search}
            onValueChange={setSearch}
          />
          <Row>
            <NumberField
              label="Places"
              value={places}
              onValueChange={setPlaces}
              min={1}
              max={8}
            />
            <NumberField
              label="Fixed places"
              value={2}
              onValueChange={nothing}
              readOnly
            />
          </Row>
        </Section>

        <Section title="Choose">
          <Checkbox
            label="Send a summary"
            hint="Once a day."
            checked={checked}
            onCheckedChange={setChecked}
          />
          <Row>
            <Checkbox
              label="Off"
              checked={false}
              onCheckedChange={setChecked}
            />
            <Checkbox
              label="Fixed"
              checked
              readOnly
              onCheckedChange={nothing}
            />
            <Checkbox
              label="Disabled"
              checked
              disabled
              onCheckedChange={nothing}
            />
          </Row>
          <Row>
            <Switch label="Sound" checked={on} onCheckedChange={setOn} />
            <Switch label="On" checked onCheckedChange={nothing} />
            <Switch label="Fixed" checked readOnly onCheckedChange={nothing} />
            <Switch
              label="Disabled"
              checked={false}
              disabled
              onCheckedChange={nothing}
            />
          </Row>
          <Choice
            label="Pace"
            options={paces}
            value={pace}
            onValueChange={setPace}
          />
          <Choice
            small
            label="Pace, small"
            options={paces.map(({ value, label }) => ({ value, label }))}
            value={pace}
            onValueChange={setPace}
          />
          <Row>
            <ViewSwitch
              label="Show as"
              options={views(["list", "board"])}
              value={view}
              onValueChange={setView}
            />
            <ViewSwitch
              label="Disabled view"
              options={views(["day", "week"])}
              value="day"
              onValueChange={nothing}
              disabled
            />
          </Row>
        </Section>

        <Section title="Words and marks">
          <Row>
            {tones.map(([tone, word]) => (
              <Status key={tone} tone={tone} word={word} />
            ))}
          </Row>
          <Row>
            {tones.map(([tone, word]) => (
              <Flag key={tone} tone={tone} word={word} />
            ))}
          </Row>
          <Row>
            <Chip>Kitchen</Chip>
            <Chip onRemove={nothing} removeLabel="Remove plan.pdf">
              plan.pdf
            </Chip>
            <Count count={6} label="6 waiting" waiting />
            <Count count={12} label="12 done" />
            {["Robin Stone", "Kim Vale", "Alex Moor", "Jo Field"].map((n) => (
              <Avatar key={n} name={n} />
            ))}
          </Row>
          <Progress label="Import" value={3} max={8} valueText="3 of 8 files" />
          <Row>
            {(Object.keys({ ...iconPaths, ...controlPaths }) as IconName[]).map(
              (icon) => (
                <Icon key={icon} name={icon} label={icon} />
              ),
            )}
          </Row>
        </Section>

        <Section title="Tabs and table">
          <Tabs
            label="Parts of the garden"
            end={<Button>Add</Button>}
            tabs={[
              {
                value: "beds",
                label: "Beds",
                count: 2,
                waits: true,
                content: (
                  <Table
                    caption="Beds"
                    hideCaption
                    columns={[
                      { header: "Name" },
                      { header: "State" },
                      { header: "Plants", align: "end" },
                    ]}
                    rows={[
                      {
                        id: "1",
                        cells: [
                          "North bed",
                          <Status key="s" tone="good" word="Done" />,
                          "14",
                        ],
                      },
                      {
                        id: "2",
                        cells: [
                          "South bed",
                          <Status key="s" tone="info" word="Working" />,
                          "9",
                        ],
                      },
                      {
                        id: "3",
                        cells: [
                          "Herbs",
                          <Status key="s" tone="you" word="Needs you" />,
                          "5",
                        ],
                      },
                    ]}
                  />
                ),
              },
              { value: "tools", label: "Tools", content: "Two spades." },
              { value: "notes", label: "Notes", content: "Nothing yet." },
            ]}
          />
        </Section>

        <Section title="States">
          <Loading />
          <EmptyState
            title="No notes yet"
            text="Notes you write appear here."
            action={<Button>Write a note</Button>}
          />
          <EmptyState
            role="alert"
            title="The notes could not be loaded"
            text="Nothing was lost."
            action={<Button>Load once more</Button>}
          />
          <Row>
            <Flag tone="neutral" word="Fixed" />
            <Flag tone="warn" word="Offline" />
            <Flag tone="warn" word="Not saved" />
          </Row>
          <Row>
            <Button variant="main" disabled>
              Publish
            </Button>
            <span>Publishing waits until you are online.</span>
          </Row>
        </Section>
      </div>

      <Dialog
        open={dialog}
        onOpenChange={setDialog}
        title="Rename the list"
        description="Everyone sees the new name."
        footer={
          <>
            <Button onClick={() => setDialog(false)}>Cancel</Button>
            <Button variant="main" onClick={() => setDialog(false)}>
              Rename
            </Button>
          </>
        }
      >
        <TextField label="New name" defaultValue={name} />
      </Dialog>
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title="Delete the list?"
        description="The list and its 14 notes are gone for good."
        confirmLabel="Delete list"
        danger
        onConfirm={nothing}
      />
      <SidePanel
        open={panel}
        onOpenChange={setPanel}
        title="North bed"
        footer={<Button onClick={() => setPanel(false)}>Done</Button>}
      >
        <Progress label="Watering" value={60} valueText="60 percent" />
        <TextArea label="Notes" />
      </SidePanel>
      <Toast
        message={toast}
        onUndo={() => setToast(undefined)}
        onClose={() => setToast(undefined)}
      />
    </>
  );
}
