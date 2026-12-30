// A window with fixed rows of buttons and a long message below all of it.
import { useState } from "react";
import {
  Button,
  DecisionCard,
  Dialog,
  FullWindow,
  SidePanel,
  Toast,
} from "../src/index.ts";
import local from "./message.module.css";
import { Row } from "./section.tsx";

const long = "The seedlings were moved to the cold frame behind the shed. "
  .repeat(5)
  .trim();

const rows = Array.from({ length: 40 }, (_, at) => `Row ${at + 1} is sown.`);

export function Message() {
  const [shown, setShown] = useState(true);
  const [open, setOpen] = useState<"dialog" | "panel" | "window">();
  const close = () => setOpen(undefined);
  const buttons = <Button variant="main">Keep the plan</Button>;
  return (
    <div className={local.window}>
      <Row>
        <Button onClick={() => setShown(true)}>Say it</Button>
        <Button onClick={() => setOpen("dialog")}>Open a dialog</Button>
        <Button onClick={() => setOpen("panel")}>Open a panel</Button>
        <Button onClick={() => setOpen("window")}>Open a window</Button>
      </Row>
      <DecisionCard
        kind="Planting"
        question="Should the beans go in the long bed?"
        pinned
        yes={{ label: "Plant them", after: "They go in.", onPress: () => {} }}
        no={{ label: "Not yet", after: "They wait.", onPress: () => {} }}
      >
        {rows.map((row) => (
          <p key={row}>{row}</p>
        ))}
      </DecisionCard>
      <Dialog
        open={open === "dialog"}
        onOpenChange={close}
        title="The long bed"
        footer={buttons}
      >
        {rows.map((row) => (
          <p key={row}>{row}</p>
        ))}
      </Dialog>
      <SidePanel
        open={open === "panel"}
        onOpenChange={close}
        title="The long bed"
        footer={buttons}
      >
        <p>Sown in spring.</p>
      </SidePanel>
      <FullWindow
        open={open === "window"}
        onOpenChange={close}
        title="The long bed"
        next={{ onClick: () => {} }}
      >
        {rows.map((row) => (
          <p key={row}>{row}</p>
        ))}
      </FullWindow>
      <Toast
        message={shown ? long : undefined}
        duration={600_000}
        onUndo={() => {}}
        onClose={() => setShown(false)}
      />
    </div>
  );
}
