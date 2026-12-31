// The way to a team server that exists already.
import { Button, TextField } from "@asmodeus/ui";
import { useState } from "react";
import { useParts } from "../../parts/context.ts";
import { joinTeamServer } from "../../shell/index.ts";
import styles from "./Setup.module.css";

export function JoinTeam() {
  const { me } = useParts();
  const [open, setOpen] = useState(false);
  const [address, setAddress] = useState("");
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string>();
  if (!open) {
    return (
      <div>
        <Button variant="quiet" onClick={() => setOpen(true)}>
          My team already uses Asmodeus
        </Button>
      </div>
    );
  }
  const send = async () => {
    setBusy(true);
    setRefused(undefined);
    try {
      await joinTeamServer(address);
    } catch (reason) {
      // The app says in a sentence what is wrong with the address.
      setRefused(typeof reason === "string" ? reason : "That did not work.");
      setBusy(false);
    }
  };
  return (
    <form
      className={styles.ask}
      onSubmit={(event) => {
        event.preventDefault();
        if (address.trim()) void send();
      }}
    >
      <TextField
        autoFocus
        label="Address of your team server"
        placeholder="https://asmodeus.company.com"
        hint={`Whoever invited you knows it. You sign in there next.${
          me.organisation
            ? " What you have on this computer stays here, and you can come back to it."
            : ""
        }`}
        value={address}
        onChange={(event) => {
          setAddress(event.target.value);
          setRefused(undefined);
        }}
        error={refused}
      />
      <div className={styles.buttons}>
        <Button
          type="submit"
          variant="main"
          disabled={!address.trim()}
          busy={busy}
        >
          Connect
        </Button>
        <Button variant="quiet" onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
