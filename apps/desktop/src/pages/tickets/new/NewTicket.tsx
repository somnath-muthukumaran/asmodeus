// A bug or a small change that is already clear, written down as a ticket.
import {
  type components,
  may,
  type Release,
  type Ticket,
} from "@asmodeus/contracts";
import {
  Button,
  Choice,
  LinkButton,
  TextArea,
  TextField,
  ViewSwitch,
} from "@asmodeus/ui";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { useKept } from "../../../files/useKept.ts";
import { useDraft } from "../../../lib/drafts.ts";
import { useSession } from "../../../lib/session.ts";
import { useApps } from "../../../parts/apps.ts";
import { plain } from "../../../parts/asking.tsx";
import { useParts } from "../../../parts/context.ts";
import { FormDialog } from "../../../parts/FormDialog.tsx";
import { useFirstWork } from "../../../parts/first-work/FirstWork.tsx";
import { listed } from "../words.ts";
import { Attached } from "./Attached.tsx";
import styles from "./NewTicket.module.css";
import { useOrigin } from "./useOrigin.ts";

type HowBad = components["schemas"]["HowBad"];

const noTitle =
  "Enter a title. It says in a few words what is wrong or what should change.";
const later = "This is sent as soon as the connection is back.";

const howBads: { value: HowBad; label: string }[] = [
  { value: "stops_people", label: "Stops people from working" },
  { value: "has_a_way_around", label: "Bad, but there is a way around" },
  { value: "small", label: "Small" },
];

/** The box of the start page, and what stands in it without a draft. */
type HomeDraft = { text: string; way: object; files?: string[] };
const noDraft: HomeDraft = { text: "", way: {} };

export function NewTicket({
  releases,
  onClose,
}: {
  releases: Release[] | undefined;
  onClose: () => void;
}) {
  const { me, go, done } = useParts();
  const { connection, outbox } = useSession();
  const { apps, app } = useApps();
  const home = useDraft(me.person.id, "home", noDraft);
  const [added, setAdded] = useState<string[]>([]);
  const kept = useKept(added, (id) => setAdded((all) => [...all, id]));

  const [kind, setKind] = useState<"bug" | "small_change">("bug");
  const [pickedApp, setPickedApp] = useState<string>();
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [howBad, setHowBad] = useState<HowBad>("has_a_way_around");
  const [releaseId, setReleaseId] = useState("");
  const [tried, setTried] = useState(false);
  const [refused, setRefused] = useState<string>();
  const [sending, setSending] = useState(false);
  const running = useRef(false);
  const here = useRef(true);
  const titleField = useRef<HTMLInputElement>(null);

  // Before the dialog looks for something to focus.
  useEffect(() => titleField.current?.focus(), []);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);

  const appId = app?.id ?? pickedApp ?? apps[0]?.id ?? "";
  const bug = kind === "bug";
  const written = [title, text].map((one) => one.trim()).filter(Boolean);
  const origin = useOrigin(appId, bug ? written.join("\n") : "");

  const planned = may(me, "releases", "edit")
    ? (releases ?? []).filter(
        (one) =>
          one.appId === appId &&
          !["released", "cancelled", "ready_to_release"].includes(one.state),
      )
    : undefined;
  const release = planned?.find((one) => one.id === releaseId)?.id;

  const offline = connection.wait !== undefined;
  const first = useFirstWork();
  const missing = tried && !title.trim();

  // Once it is on its way there is nothing left to lose.
  const unsaved = !sending && (written.length > 0 || kept.files.length > 0);
  const closed = () => {
    if (sending) {
      if (offline) done(later);
    } else {
      for (const file of kept.files) kept.onRemove(file.id);
    }
    onClose();
  };

  const startIdea = () => {
    if (written.length || kept.ids.length) {
      const now = home.value;
      home.change({
        ...now,
        text: [now.text.trim() && now.text, ...written]
          .filter(Boolean)
          .join("\n\n"),
        ...(kept.ids.length && {
          files: [...(now.files ?? []), ...kept.ids],
        }),
      });
    }
    go("/");
  };

  const create = async (event: FormEvent) => {
    event.preventDefault();
    if (running.current || kept.busy || !appId) return;
    const name = title.trim();
    if (!name) {
      setTried(true);
      titleField.current?.focus();
      return;
    }
    running.current = true;
    if (may(me, "start", "on") && !(await first.ready(appId))) {
      running.current = false;
      return;
    }
    setSending(true);
    setRefused(undefined);
    try {
      const ticket = await outbox.command<Ticket>(
        "/tickets",
        {
          appId,
          title: name,
          kind,
          path: "quick_fix",
          note: {
            text: text.trim() || name,
            where: "Not named. See the text.",
            // This is the one check of the ticket, in the words of the person.
            howToCheck: `“${name}” works as described.`,
          },
          ...(bug && { howBad }),
          ...(release && { releaseId: release }),
          ...(kept.ids.length && { attachmentIds: kept.ids }),
          ...(bug &&
            origin.confirmed && { cameFromId: origin.confirmed.ticketId }),
          begin: true,
        },
        `The ticket “${name}”`,
      );
      done(
        `${ticket.number} created.${
          may(me, "start", "on")
            ? " An agent starts at once."
            : " Whoever decides about new bugs and small changes has a card."
        }`,
      );
      if (here.current) onClose();
    } catch (error) {
      running.current = false;
      // Closed meanwhile: then only a message can say it.
      if (!here.current) {
        done(`The ticket “${name}” was not created. ${plain(error)}`);
        return;
      }
      setSending(false);
      setRefused(plain(error));
    }
  };

  const from = origin.confirmed ?? origin.suggested;

  return (
    <FormDialog
      title="New ticket"
      description="For a bug or a small change that is already clear. It starts in Ready for plan."
      lost={
        unsaved
          ? "The ticket is not created, and what you wrote is lost."
          : undefined
      }
      onClose={closed}
    >
      {(close) => (
        <form className={styles.form} noValidate onSubmit={create}>
          <div>
            <ViewSwitch
              label="Kind"
              options={[
                { value: "bug", label: "Bug" },
                { value: "small_change", label: "Small change" },
              ]}
              value={kind}
              onValueChange={(next) => setKind(next as typeof kind)}
            />
          </div>
          {!app && apps.length > 1 && (
            <Choice
              small
              label="App"
              options={apps.map((one) => ({ value: one.id, label: one.name }))}
              value={appId}
              onValueChange={setPickedApp}
            />
          )}
          <div {...(missing && { role: "alert" })}>
            <TextField
              ref={titleField}
              label="Title"
              placeholder="For example: Refund email shows the wrong currency"
              value={title}
              {...(missing && { error: noTitle })}
              onChange={(event) => setTitle(event.target.value)}
            />
          </div>
          <TextArea
            label="What happens, and what should happen"
            placeholder="Steps, links or error text"
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
          {bug && (
            <Choice
              small
              label="How bad is it?"
              options={howBads}
              value={howBad}
              onValueChange={(next) => setHowBad(next as HowBad)}
            />
          )}
          {planned && (
            <Choice
              small
              label="Release (optional)"
              options={[
                { value: "", label: "Decide later" },
                ...planned.map((one) => ({ value: one.id, label: one.name })),
              ]}
              value={release ?? ""}
              onValueChange={setReleaseId}
            />
          )}
          <Attached kept={kept} offline={offline} />
          {first.dialog}
          {bug && from && (
            <div className={styles.row} role="status">
              {origin.confirmed ? (
                <>
                  <span>
                    Comes from {from.number} {from.title}
                  </span>
                  <Button onClick={origin.undo}>Undo</Button>
                </>
              ) : (
                <>
                  <span>
                    This may come from {from.number} {from.title}.
                    {from.names.length > 0 &&
                      ` It changed ${listed(from.names)}.`}
                  </span>
                  <Button onClick={origin.accept}>Yes, it does</Button>
                  <Button onClick={origin.refuse}>No</Button>
                </>
              )}
            </div>
          )}
          {refused && (
            <p role="alert" className={styles.error}>
              {refused}
            </p>
          )}
          {sending && offline && (
            <p role="status" className={styles.note}>
              No connection. {later}
            </p>
          )}
          <div className={styles.foot}>
            <LinkButton disabled={sending} onClick={startIdea}>
              Needs decisions first? Start an idea
            </LinkButton>
            <Button onClick={close}>Cancel</Button>
            <Button
              type="submit"
              variant="main"
              busy={sending}
              disabled={kept.busy || !appId}
            >
              Create ticket
            </Button>
          </div>
        </form>
      )}
    </FormDialog>
  );
}
