// The pages that people and agents read before they work.
import type { KnowledgeTree, PersonShort } from "@asmodeus/contracts";
import { Button, PageHead, PageState } from "@asmodeus/ui";
import { type ReactNode, useEffect, useState } from "react";
import { usePrefs } from "../../app/prefs.ts";
import { useLoaded, useSession } from "../../lib/session.ts";
import { useParts } from "../../parts/context.ts";
import { OneApp } from "../arsenal/OneApp.tsx";
import { FolderPage } from "./FolderPage.tsx";
import styles from "./Knowledge.module.css";
import { OnePage } from "./OnePage.tsx";
import { Overview } from "./Overview.tsx";
import { Pages } from "./Pages.tsx";
import type { Show } from "./words.ts";

const title = "Knowledge";

export function Knowledge() {
  const { me } = useParts();
  const [prefs, save] = usePrefs(me.person.id);
  useEffect(() => {
    if (!prefs.knowledgeSeen) save({ knowledgeSeen: true });
  });
  return (
    <OneApp
      title={title}
      about="Agents read these pages before they work. If a page is missing or old, they guess."
      each="Each app has its own pages, beside those that all apps share."
      none={{
        title: "No pages yet",
        text: "What agents read before they work stands here: pages about this app, its words and its rules. They grow with the work.",
      }}
    >
      {(id, pick) => <OfApp key={id} id={id} pick={pick} />}
    </OneApp>
  );
}

/** What every part of this page works with. */
export type Known = {
  appId: string;
  tree: KnowledgeTree;
  people: PersonShort[];
  reload: () => void;
  open: (next: { page?: string; folder?: string }) => void;
};

function OfApp({ id, pick }: { id: string; pick: ReactNode }) {
  const { address, go, back } = useParts();
  const { connection } = useSession();
  const params = new URLSearchParams(address.split("?", 2)[1] ?? "");
  const page = params.get("page") ?? undefined;
  const folder = params.get("folder") ?? undefined;
  const [show, setShow] = useState<Show>("all");
  const { data, error, reload } = useLoaded<KnowledgeTree>(
    `/apps/${id}/knowledge`,
    [
      "app",
      "page",
      "knowledge_folder",
      "knowledge_gap",
      "document",
      "idea",
      "message",
    ],
  );
  const people = useLoaded<PersonShort[]>("/people", ["person"]).data ?? [];
  const before = back && back.label !== title ? { back } : {};
  if (!data) {
    return (
      <div className={styles.main}>
        <PageHead title={title} {...before} actions={pick} />
        {error ? (
          <PageState
            kind="error"
            title="The pages do not load"
            text={error}
            action={<Button onClick={reload}>Try again</Button>}
          />
        ) : (
          <PageState kind="loading" title="Loading the pages" />
        )}
      </div>
    );
  }
  const known: Known = {
    appId: id,
    tree: data,
    people,
    reload,
    open: (next) => {
      const text = new URLSearchParams(next).toString();
      go(`/knowledge${text && `?${text}`}`);
    },
  };
  const shown = data.folders.find((one) => one.id === folder);
  return (
    <div className={styles.page}>
      <Pages
        known={known}
        pick={pick}
        show={show}
        onShow={setShow}
        page={page}
        folder={shown?.id}
      />
      <div className={styles.main}>
        {connection.title && (
          <PageState kind="offline" text="You see what was loaded last." />
        )}
        {page ? (
          <OnePage key={page} known={known} id={page} />
        ) : shown ? (
          <FolderPage key={shown.id} known={known} folder={shown} />
        ) : (
          <Overview
            known={known}
            before={before}
            onLook={() => setShow("look")}
          />
        )}
      </div>
    </div>
  );
}
