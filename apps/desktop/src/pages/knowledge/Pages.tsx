// The tree of folders and pages, with the search and the filter above it.
import { type KnowledgeTree, may } from "@asmodeus/contracts";
import {
  Button,
  Icon,
  LinkButton,
  SearchField,
  Tree,
  ViewSwitch,
} from "@asmodeus/ui";
import { type ReactNode, useEffect, useState } from "react";
import { useLoaded } from "../../lib/session.ts";
import { useParts } from "../../parts/context.ts";
import { FolderForm } from "./FolderForm.tsx";
import styles from "./Knowledge.module.css";
import type { Known } from "./Knowledge.tsx";
import {
  above,
  folderKey,
  foldersIn,
  needsLook,
  openAtFirst,
  pageKey,
  type Show,
  toNodes,
} from "./words.ts";

/** A search is asked for when the person stops for a moment. */
const pause = 250;

export function Pages({
  known,
  pick,
  show,
  onShow,
  page,
  folder,
}: {
  known: Known;
  pick: ReactNode;
  show: Show;
  onShow: (show: Show) => void;
  page: string | undefined;
  folder: string | undefined;
}) {
  const { me } = useParts();
  const { appId, tree, open } = known;
  const [find, setFind] = useState("");
  const [asked, setAsked] = useState("");
  const [opened, setOpened] = useState(openAtFirst);
  const [making, setMaking] = useState(false);
  const words = find.trim();
  useEffect(() => {
    const timer = setTimeout(() => setAsked(words), pause);
    return () => clearTimeout(timer);
  }, [words]);
  const found = useLoaded<KnowledgeTree>(
    words && asked
      ? `/apps/${appId}/knowledge?${new URLSearchParams({ find: asked })}`
      : undefined,
    ["page", "document"],
  );

  // The page that is open is always in sight, however the person came to it.
  const inFolder = page
    ? tree.pages.find((one) => one.id === page)?.folder
    : tree.folders.find((one) => one.id === folder)?.parent;
  const way = above(tree.folders, inFolder)
    .map(({ id }) => folderKey(id))
    .join();
  useEffect(() => {
    if (way) setOpened((now) => [...new Set([...now, ...way.split(",")])]);
  }, [way]);

  const here = (one: KnowledgeTree["pages"][number]) =>
    show === "all" ||
    (show === "mine" ? one.ownerId === me.person.id : needsLook(one));
  // Titles are found at once, and what stands inside pages follows.
  const answered = asked === words ? found.data : undefined;
  const wanted = words
    ? answered
      ? here
      : (one: KnowledgeTree["pages"][number]) =>
          here(one) && one.title.toLowerCase().includes(words.toLowerCase())
    : show === "all"
      ? undefined
      : here;
  const nodes = toNodes(
    { folders: tree.folders, pages: (answered ?? tree).pages },
    wanted,
  );
  const all = foldersIn(nodes);
  // What was looked for stands open.
  const isOpen = wanted ? all : opened;

  return (
    <nav className={styles.tree} aria-label="Pages">
      <div className={styles.top}>
        <div className={styles.row}>
          <h2 className={styles.name}>Knowledge</h2>
          <Button
            variant="quiet"
            aria-current={!page && !folder ? "page" : undefined}
            onClick={() => open({})}
          >
            Overview
          </Button>
        </div>
        {pick}
        <SearchField
          label="Search pages and sections"
          value={find}
          onValueChange={setFind}
        />
        <div className={styles.row}>
          <ViewSwitch
            label="Show"
            options={[
              { value: "all", label: "All" },
              ...(me.alone ? [] : [{ value: "mine", label: "Mine" }]),
              { value: "look", label: "Needs a look" },
            ]}
            value={show}
            onValueChange={(next) => onShow(next as Show)}
          />
        </div>
        {!wanted && (
          <div className={styles.links}>
            <LinkButton onClick={() => setOpened(all)}>Expand all</LinkButton>
            <LinkButton onClick={() => setOpened([])}>Collapse</LinkButton>
          </div>
        )}
        {words && found.error && (
          <p className={styles.refused} role="alert">
            Only titles are searched now. {found.error}
          </p>
        )}
      </div>
      <div className={styles.entries}>
        <Tree
          label="Pages and folders"
          nodes={nodes}
          {...((page || folder) && {
            current: page ? pageKey(page) : folderKey(folder ?? ""),
          })}
          open={isOpen}
          onOpenChange={(next) => {
            if (!wanted) setOpened(next);
          }}
          onSelect={(key) => {
            const [kind, ...rest] = key.split(":");
            const id = rest.join(":");
            if (kind === "page") return open({ page: id });
            setOpened((now) => [...new Set([...now, key])]);
            open({ folder: id });
          }}
          empty={
            words
              ? "No page fits. Choose All or clear the search. Agents search the same way, so this may be a gap worth writing."
              : show === "mine"
                ? "You own no page yet."
                : "Nothing needs a look."
          }
        />
      </div>
      {may(me, "knowledge", "edit") && (
        <div className={styles.foot}>
          <Button onClick={() => setMaking(true)}>
            <Icon name="plus" />
            New folder
          </Button>
        </div>
      )}
      {making && (
        <FolderForm
          known={known}
          parent={folder ?? inFolder}
          onClose={() => setMaking(false)}
        />
      )}
    </nav>
  );
}
