import { useState } from "react";
import {
  type AttachedFile,
  type Attachment,
  Button,
  Chip,
  Files,
  Message,
  MessageBox,
  TalkEvent,
  WishCard,
  WishCards,
} from "../src/index.ts";
import styles from "./gallery.module.css";
import { Section } from "./section.tsx";

const long =
  "Raspberrycanesandgooseberrybushesalongthesouthernwallofthewalledgarden";

const open = () => {};
let added = 0;

const noLink = async () => "This is not a web address.";
const attached: AttachedFile[] = [
  {
    id: "a",
    name: "recipe.pdf",
    kind: "file",
    note: "PDF · 2.1 MB",
    forAgent: true,
  },
  {
    id: "b",
    name: "example.org/pumpkins",
    kind: "link",
    note: "A page",
    forAgent: false,
  },
  { id: "c", name: "photo.png", kind: "file", forAgent: true, progress: 42 },
  {
    id: "d",
    name: `${long}.csv`,
    kind: "file",
    error: "It did not arrive.",
    retry: true,
  },
  {
    id: "e",
    name: "film.mov",
    kind: "file",
    error: "This file is larger than 25 MB.",
  },
];

function Box(props: { offline?: boolean; name: string; error?: string }) {
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState("Stir");
  const [sent, setSent] = useState<string[]>([]);
  const [files, setFiles] = useState<Attachment[]>([]);
  return (
    <>
      <MessageBox
        label={props.name}
        placeholder="What shall we cook?"
        value={value}
        onValueChange={setValue}
        busy={busy}
        busyText="The cook looks into the pantry"
        onShiftTab={() => setMode(mode === "Stir" ? "Taste" : "Stir")}
        said={`Mode: ${mode}`}
        onLink={noLink}
        offline={props.offline ?? false}
        {...(props.error && { error: props.error })}
        attachments={files}
        onSend={() => {
          setSent([...sent, value]);
          setValue("");
          setFiles([]);
          setBusy(true);
        }}
        {...(busy && { onStop: () => setBusy(false) })}
        onFiles={(chosen) =>
          setFiles((all) => [
            ...all,
            ...chosen.map((file) => ({ id: `${added++}`, name: file.name })),
          ])
        }
        onRemove={(id) =>
          setFiles((all) => all.filter((file) => file.id !== id))
        }
        place={<Chip>in the kitchen</Chip>}
        options={<Button variant="quiet">{mode}</Button>}
      />
      <output>{sent.join(", ")}</output>
    </>
  );
}

function Wish({ price }: { price?: boolean }) {
  const [state, setState] = useState<"open" | "busy" | "started" | "thrown">(
    "open",
  );
  const [far, setFar] = useState("all");
  const settle = (next: "started" | "thrown") => () => {
    setState("busy");
    setTimeout(() => setState(next), 300);
  };
  return (
    <WishCard
      kind="New dish"
      title={price ? "A soup from the last pumpkins" : "Fix the salt jar lid"}
      text="First a short list of what is needed, then the shopping, then the cooking."
      {...(price && { price: "€6 to €9", priceLine: "about two pots" })}
      {...(price && {
        howFar: {
          options: [
            { value: "all", label: "Whole meal" },
            { value: "list", label: "Only the list" },
            { value: "shop", label: "Up to shopping" },
            { value: "chop", label: "Up to chopping" },
          ],
          value: far,
          onValueChange: setFar,
        },
      })}
      yes={{
        label: price ? "Cook it" : "Mend it",
        after: "The cook begins now and asks you things here.",
        onPress: settle("started"),
      }}
      others={[
        {
          label: "Only a snack",
          after: "One plate, no shopping.",
          onPress: settle("thrown"),
        },
      ]}
      state={state}
      stateText="Said just now."
      action={{ label: "Bring it back", onPress: () => setState("open") }}
    />
  );
}

export function Talk() {
  return (
    <div className={styles.sections}>
      <Section title="Messages">
        <Message from="person" name="Ada Field" time="09:52">
          Can we use the green tomatoes?
        </Message>
        <Message
          from="person"
          name="Ada Field"
          time="09:52"
          note="edited"
          files={["pantry.csv", `${long}.pdf`]}
          actions={[
            { label: "Copy", onSelect: open },
            { label: "Edit", onSelect: open },
          ]}
        >
          This is what is left.
        </Message>
        <TalkEvent time="09:53">Ada added a photo</TalkEvent>
        <Message from="app" name="Kitchen" time="09:53">
          Yes. They fry well with a little cornmeal.
        </Message>
        <Message from="app" name="Kitchen" state="writing" />
        <Message from="person" name="Ada Field" state="failed" onRetry={open}>
          And the red ones?
        </Message>
        <Message from="person" name={long}>
          {long}
        </Message>
        <TalkEvent>{long}</TalkEvent>
      </Section>
      <Section title="Many messages">
        <div
          style={{
            display: "grid",
            gap: "0.5rem",
            maxHeight: "24rem",
            overflow: "auto",
          }}
        >
          {Array.from({ length: 500 }, (_, index) => `${index + 1}`).map(
            (n) => (
              <Message key={n} from="app" name={`Note ${n}`}>
                Pot {n} is warm.
              </Message>
            ),
          )}
        </div>
      </Section>
      <Section title="Two wishes">
        <WishCards>
          <Wish price />
          <Wish />
        </WishCards>
      </Section>
      <Section title="Wish, other states">
        <WishCards>
          <WishCard
            kind="Small job"
            title={long}
            text={long}
            price={long}
            priceLine={long}
            yes={{ label: long, after: long, onPress: open }}
            more={[
              { label: "It was only a question", onPress: open },
              { label: "No, throw it away", onPress: open },
            ]}
          />
          <WishCard
            kind="Started one"
            title="Bake bread"
            text="One loaf."
            yes={{ label: "Bake", after: "Now.", onPress: open }}
            state="started"
          />
          <WishCard
            kind="Dropped one"
            title="Pickle radishes"
            text="Two jars."
            yes={{ label: "Pickle", after: "Now.", onPress: open }}
            state="thrown"
          />
        </WishCards>
      </Section>
      <Section title="Files, none yet">
        <Files files={[]} onFiles={open} onLink={noLink} />
      </Section>
      <Section title="Files, every state">
        <Files
          files={attached}
          onFiles={open}
          onLink={noLink}
          onForAgent={open}
          onRemove={open}
          onRetry={open}
        />
      </Section>
      <Section title="Files, offline">
        <Files
          files={attached.slice(0, 2)}
          onFiles={open}
          onLink={noLink}
          onForAgent={open}
          onRemove={open}
          offline
        />
      </Section>
      <Section title="Files, view only">
        <Files files={attached.slice(0, 2)} />
      </Section>
      <Section title="Box">
        <Box name="Message" />
      </Section>
      <Section title="Box, offline">
        <Box name="Offline message" offline />
      </Section>
      <Section title="Box, error and files">
        <Box name="Broken message" error="The message was not taken." />
        <MessageBox
          label="Full message"
          value={`${long}\n`.repeat(30)}
          onValueChange={open}
          onSend={open}
          onRemove={open}
          attachments={[
            { id: "a", name: "recipe.pdf" },
            { id: "b", name: "photo.png", state: "uploading" },
            { id: "c", name: `${long}.txt`, state: "failed" },
          ]}
        />
      </Section>
      <Section title="Box, many files">
        <MessageBox
          label="Crowded message"
          value=""
          onValueChange={open}
          onSend={open}
          onRemove={open}
          attachments={Array.from({ length: 500 }, (_, index) => ({
            id: `${index}`,
            name: `page-${index}.png`,
          }))}
        />
      </Section>
    </div>
  );
}
