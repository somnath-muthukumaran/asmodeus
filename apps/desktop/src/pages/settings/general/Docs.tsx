import { Button, Choice, SettingsGroup, TextField } from "@asmodeus/ui";
import { useState } from "react";
import { FormDialog } from "../../../parts/FormDialog.tsx";
import styles from "../Settings.module.css";
import own from "./General.module.css";
import type { PartProps } from "./General.tsx";

/** Where the signed documents of ideas are kept as files. */
export function Docs({ now, edits, change }: PartProps) {
  const [open, setOpen] = useState(false);
  const { docsRepository } = now;
  const before = docsRepository ? { docsRepository } : { docsInApps: true };
  return (
    <SettingsGroup heading="Docs">
      <div className={own.pad}>
        <Choice
          label="Where the docs live"
          readOnly={!edits}
          value={docsRepository ? "one" : "apps"}
          onValueChange={(value) =>
            value === "one"
              ? setOpen(true)
              : change(
                  { docsInApps: true },
                  "Each app keeps its docs in its repository.",
                  before,
                )
          }
          options={[
            {
              value: "apps",
              label: "In each app's repository",
              lines: [
                "docs/ next to the code, so agents pull them with it. The default.",
              ],
            },
            {
              value: "one",
              label: "A private docs repository",
              lines: [
                docsRepository
                  ? `${docsRepository.address}, a folder for each app.`
                  : "One repository for all apps, a folder for each.",
              ],
            },
          ]}
        />
        {docsRepository && edits && (
          <div>
            <Button onClick={() => setOpen(true)}>Change the repository</Button>
          </div>
        )}
      </div>
      {open && (
        <Repository
          {...(docsRepository && { from: docsRepository })}
          onClose={() => setOpen(false)}
          onSave={(next) => {
            change(
              { docsRepository: next },
              `The docs go to ${next.address}.`,
              before,
            );
            setOpen(false);
          }}
        />
      )}
    </SettingsGroup>
  );
}

type Place = NonNullable<PartProps["now"]["docsRepository"]>;

function Repository({
  from,
  onSave,
  onClose,
}: {
  from?: Place;
  onSave: (next: Place) => void;
  onClose: () => void;
}) {
  const [address, setAddress] = useState(from?.address ?? "");
  const [mainBranch, setMainBranch] = useState(from?.mainBranch ?? "main");
  const [wrong, setWrong] = useState(false);
  return (
    <FormDialog
      title="A private docs repository"
      description="Signed documents are written there from now on. What is in the repositories of the apps stays there."
      onClose={onClose}
    >
      {(close) => (
        <form
          className={styles.form}
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            if (!address.trim() || !mainBranch.trim()) setWrong(true);
            else
              onSave({
                address: address.trim(),
                mainBranch: mainBranch.trim(),
              });
          }}
        >
          <TextField
            label="Address"
            placeholder="git@github.com:company/docs.git"
            hint="The computers that work need Git access to it already."
            value={address}
            error={wrong ? "The address and the branch are needed" : undefined}
            onChange={(event) => {
              setAddress(event.target.value);
              setWrong(false);
            }}
          />
          <TextField
            label="Main branch"
            value={mainBranch}
            onChange={(event) => setMainBranch(event.target.value)}
          />
          <div className={styles.buttons}>
            <Button onClick={close}>Cancel</Button>
            <Button type="submit" variant="main">
              Save
            </Button>
          </div>
        </form>
      )}
    </FormDialog>
  );
}
