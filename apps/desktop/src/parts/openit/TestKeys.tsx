// Test keys for what an app needs to be real while a person tries it. A key goes
// to the key store of this computer, not to the server, and never comes back.
import { Button, TextField, visible } from "@asmodeus/ui";
import { type FormEvent, useState } from "react";
import { forgetTestKey, keepTestKey, type TestKey } from "../../shell/index.ts";
import { plain } from "../asking.tsx";
import styles from "./OpenIt.module.css";

/** Where the tests of well-known services run. */
const known: [RegExp, string][] = [
  [/stripe/i, "api.stripe.com"],
  [/razorpay/i, "api.razorpay.com"],
  [/paypal/i, "api-m.sandbox.paypal.com"],
  [/mollie/i, "api.mollie.com"],
];
export const addressFor = (name: string) =>
  known.find(([is]) => is.test(name))?.[1] ?? "";

export function TestKeys({
  appId,
  missing,
  kept,
  onChanged,
}: {
  appId: string;
  /** Settings without a value. */
  missing: string[];
  kept: TestKey[];
  /** Hears that the app has to be opened again to see it. */
  onChanged: () => void;
}) {
  const [name, setName] = useState<string>();
  const [value, setValue] = useState("");
  const [host, setHost] = useState("");
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState<string>();

  const ask = (next: string | undefined) => {
    setName(next);
    setValue("");
    setHost(next ? addressFor(next) : "");
    setWrong(undefined);
  };
  const change = async (what: () => Promise<void>) => {
    setBusy(true);
    setWrong(undefined);
    try {
      await what();
      ask(undefined);
      onChanged();
    } catch (reason) {
      setWrong(typeof reason === "string" ? reason : plain(reason));
    }
    setBusy(false);
  };
  const keep = (event: FormEvent) => {
    event.preventDefault();
    if (name) void change(() => keepTestKey(appId, name, value, host));
  };

  return (
    <>
      {name ? (
        <form className={styles.form} onSubmit={keep}>
          <p>
            <strong>A test key for {visible(name)}</strong>
          </p>
          <p>
            Code that an agent wrote can see this key while the app runs. So use
            a test key that can do no harm, never a live one.
          </p>
          <TextField
            label="Test key"
            type="password"
            autoComplete="off"
            spellCheck={false}
            autoFocus
            required
            value={value}
            onChange={(event) => setValue(event.target.value)}
          />
          <TextField
            label="Address of the service"
            hint="The app reaches only addresses that are named here. Leave it empty when the value is not for a service."
            placeholder="api.example.com"
            spellCheck={false}
            value={host}
            onChange={(event) => setHost(event.target.value)}
          />
          <p className={styles.quiet}>
            It is kept in the key store of this computer. Only the running app
            gets it.
          </p>
          <div className={styles.row}>
            <Button type="submit" variant="main" disabled={busy || !value}>
              Keep it and open again
            </Button>
            <Button variant="quiet" onClick={() => ask(undefined)}>
              Cancel
            </Button>
          </div>
        </form>
      ) : (
        missing.length > 0 && (
          <div className={styles.row}>
            {missing.map((one) => (
              <Button key={one} onClick={() => ask(one)}>
                Add a test key for {visible(one)}
              </Button>
            ))}
          </div>
        )
      )}
      {wrong && (
        <p role="alert" className={styles.bad}>
          {visible(wrong)}
        </p>
      )}
      {kept.length > 0 && (
        <ul className={styles.list} aria-label="Test keys">
          {kept.map((one) => (
            <li key={one.name}>
              <span>
                {visible(one.name)} has a test key
                {one.host && `, only for ${visible(one.host)}`}
              </span>
              <Button
                variant="quiet"
                disabled={busy}
                aria-label={`Remove the test key for ${visible(one.name)}`}
                onClick={() =>
                  void change(() => forgetTestKey(appId, one.name))
                }
              >
                Remove
              </Button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
