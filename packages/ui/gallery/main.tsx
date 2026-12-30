import { type ComponentType, StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  type Appearance,
  applyAppearance,
  Switch,
  ViewSwitch,
} from "../src/index.ts";
import "../src/styles.css";
import { Controls } from "./controls.tsx";
import { Frame } from "./frame.tsx";
import styles from "./gallery.module.css";
import { Lists } from "./lists.tsx";
import { Message } from "./message.tsx";
import { Read } from "./read.tsx";
import { query, views } from "./section.tsx";
import { Shared } from "./shared.tsx";
import { Talk } from "./talk.tsx";
import { Work } from "./work.tsx";

const pages: Record<string, ComponentType> = {
  controls: Controls,
  frame: Frame,
  lists: Lists,
  work: Work,
  talk: Talk,
  read: Read,
  shared: Shared,
  message: Message,
};

function Gallery() {
  const [appearance, setAppearance] = useState<Appearance>({
    theme: (query.get("theme") as Appearance["theme"]) ?? "system",
    textSize: (query.get("size") as Appearance["textSize"]) ?? "default",
    density: (query.get("density") as Appearance["density"]) ?? "comfortable",
    reducedMotion: query.get("motion") === "reduced",
  });
  useEffect(() => applyAppearance(appearance), [appearance]);
  const change = (part: Partial<Appearance>) =>
    setAppearance({ ...appearance, ...part });

  const [page, setPage] = useState(query.get("page") ?? "controls");
  const Page = pages[page] ?? Controls;

  return (
    <main className={styles.page}>
      <div className={styles.bar}>
        <h1>Gallery</h1>
        <ViewSwitch
          label="Page"
          options={views(Object.keys(pages))}
          value={page}
          onValueChange={setPage}
        />
        <ViewSwitch
          label="Theme"
          options={views(["light", "dark", "system"])}
          value={appearance.theme}
          onValueChange={(theme) =>
            change({ theme: theme as Appearance["theme"] })
          }
        />
        <ViewSwitch
          label="Text size"
          options={views(["small", "default", "large"])}
          value={appearance.textSize}
          onValueChange={(size) =>
            change({ textSize: size as Appearance["textSize"] })
          }
        />
        <ViewSwitch
          label="Density"
          options={views(["comfortable", "compact"])}
          value={appearance.density}
          onValueChange={(density) =>
            change({ density: density as Appearance["density"] })
          }
        />
        <Switch
          label="Reduce motion"
          checked={appearance.reducedMotion}
          onCheckedChange={(reducedMotion) => change({ reducedMotion })}
        />
      </div>
      <Page key={page} />
    </main>
  );
}

const root = document.getElementById("root");
if (root) {
  createRoot(root).render(
    <StrictMode>
      <Gallery />
    </StrictMode>,
  );
}
