import type { AppDetails, Repository, TestAddress } from "@asmodeus/contracts";
import { Button, Checkbox, TextField } from "@asmodeus/ui";
import { useState } from "react";
import { useParts } from "../../../parts/context.ts";
import { FormDialog } from "../../../parts/FormDialog.tsx";
import { useRun } from "../../home/useRun.ts";
import styles from "../Settings.module.css";
import type { SendApp } from "./useApp.ts";
import { partOf } from "./words.ts";

/** The address of a service somewhere else, and the yes to it. */
export function TestEnvironment({
  one,
  repository,
  send,
  onClose,
}: {
  one: AppDetails;
  repository: Repository;
  send: SendApp;
  onClose: () => void;
}) {
  const { done } = useParts();
  const { busy, refused, run } = useRun();
  const before = partOf(one, repository.id)?.testEnvironment?.address ?? "";
  const [address, setAddress] = useState(before);
  const [yes, setYes] = useState(false);
  const typed = address.trim();
  const { name } = repository;
  const save = () =>
    run(async () => {
      await send("PUT", `/repositories/${repository.id}/test-environment`, {
        address: typed,
      } satisfies TestAddress);
      onClose();
      done(`${name} is answered from its test environment when it cannot run.`);
    });
  return (
    <FormDialog
      title={`A test environment for ${name}`}
      description={`When you open a result and ${name} cannot run on the computer, this address answers instead of its description. The page says so. Agents never reach it.`}
      lost={typed === before ? undefined : "The address is not kept."}
      onClose={onClose}
    >
      {(close) => (
        <form
          className={styles.form}
          onSubmit={(event) => {
            event.preventDefault();
            if (yes && typed) save();
          }}
        >
          <TextField
            label="Address"
            placeholder="https://billing.test.example.com"
            hint="On the internet and encrypted. No name, password or key in it."
            value={address}
            onChange={(event) => {
              setAddress(event.target.value);
              setYes(false);
            }}
          />
          <Checkbox
            label="Yes, results may send data to this address"
            hint="It is for tests, and customers do not use it."
            checked={yes}
            disabled={!typed}
            onCheckedChange={setYes}
          />
          {refused && (
            <p className={styles.refused} role="alert">
              {refused}
            </p>
          )}
          <div className={styles.buttons}>
            <Button onClick={close}>Cancel</Button>
            <Button
              type="submit"
              variant="main"
              busy={busy}
              disabled={!yes || !typed}
            >
              Use it
            </Button>
          </div>
        </form>
      )}
    </FormDialog>
  );
}
