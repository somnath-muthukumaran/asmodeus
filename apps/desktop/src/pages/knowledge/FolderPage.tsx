// One folder: what stands in it.
import { type KnowledgeFolderLine, may } from "@asmodeus/contracts";
import { Button, PageHead, RowList } from "@asmodeus/ui";
import { useState } from "react";
import { useParts } from "../../parts/context.ts";
import { ListState } from "../../parts/ListState.tsx";
import { Time } from "../../parts/time.tsx";
import { FolderForm } from "./FolderForm.tsx";
import styles from "./Knowledge.module.css";
import type { Known } from "./Knowledge.tsx";
import { Way } from "./OnePage.tsx";
import { count, folderKey, pageKey, stateFlag } from "./words.ts";

export function FolderPage({
  known,
  folder,
}: {
  known: Known;
  folder: KnowledgeFolderLine;
}) {
  const { me } = useParts();
  const { tree, open } = known;
  const [form, setForm] = useState<"new" | "change">();
  const edit = may(me, "knowledge", "edit");
  const folders = tree.folders.filter((one) => one.parent === folder.id);
  const pages = tree.pages.filter((one) => one.folder === folder.id);
  return (
    <>
      <Way known={known} folder={folder.parent} name={folder.name} />
      <PageHead
        title={folder.name}
        {...(folder.about && { text: folder.about })}
        actions={
          edit && (
            <div className={styles.buttons}>
              {folder.revision !== undefined && (
                <Button onClick={() => setForm("change")}>
                  Rename or move
                </Button>
              )}
              {folder.holds && (
                <Button onClick={() => setForm("new")}>New folder</Button>
              )}
            </div>
          )
        }
      />
      <div className={styles.scroll}>
        <div className={styles.content}>
          <ListState
            total={folders.length + pages.length}
            empty={{
              title: "This folder is empty",
              text: folder.holds
                ? "Pages that are written for it stand here."
                : "The app fills it while it works.",
            }}
          >
            <RowList
              label={folder.name}
              titleHeader="Name"
              columns={[
                { header: "Last changed", width: "7rem", align: "end" },
              ]}
              groups={[
                {
                  id: "all",
                  rows: [
                    ...pages.map((page) => ({
                      id: pageKey(page.id),
                      title: page.title,
                      ...(page.state !== "current" && {
                        flags: [stateFlag(page)],
                      }),
                      cells: [
                        page.changedAt ? <Time at={page.changedAt} /> : "",
                      ],
                    })),
                    ...folders.map((one) => ({
                      id: folderKey(one.id),
                      title: one.name,
                      note:
                        one.about ??
                        `Folder with ${count(tree.pages.filter((page) => page.folder === one.id).length, "page")}`,
                      cells: [""],
                    })),
                  ],
                },
              ]}
              onOpen={(key) => {
                const id = key.slice(key.indexOf(":") + 1);
                open(key.startsWith("page:") ? { page: id } : { folder: id });
              }}
            />
          </ListState>
        </div>
      </div>
      {form && (
        <FolderForm
          known={known}
          {...(form === "change" ? { folder } : { parent: folder.id })}
          onClose={() => setForm(undefined)}
        />
      )}
    </>
  );
}
