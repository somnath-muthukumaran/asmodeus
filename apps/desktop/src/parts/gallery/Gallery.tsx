// The shared parts with made-up data, at /parts while developing.
import {
  accessDefaults,
  type Me,
  type PersonShort,
  type Role,
} from "@asmodeus/contracts";
import {
  type Appearance,
  applyAppearance,
  Button,
  PageState,
  Switch,
  TextField,
  ViewSwitch,
} from "@asmodeus/ui";
import { type ReactNode, useEffect, useState } from "react";
import type { Api } from "../../app/api.ts";
import { useRouter } from "../../app/router.ts";
import { roleNames } from "../../app/words.ts";
import { connectionOf } from "../../lib/connection.ts";
import { useDraft } from "../../lib/drafts.ts";
import { Outbox } from "../../lib/outbox.ts";
import { type Session, SessionContext } from "../../lib/session.ts";
import { ActButton } from "../ActButton.tsx";
import { Aside, type AsideEvent } from "../Aside.tsx";
import { useAsking } from "../asking.tsx";
import { PartsContext, useParts } from "../context.ts";
import { ListHead } from "../ListHead.tsx";
import { ListState, type ListStateProps } from "../ListState.tsx";
import { OwnerMenu } from "../OwnerMenu.tsx";
import { mine, useScope } from "../scope.ts";
import { Technical } from "../technical.tsx";
import { Time } from "../time.tsx";
import { ViewOptions } from "../ViewOptions.tsx";
import { useView, type ViewSpec } from "../view.ts";
import { DecisionStates } from "./decision.tsx";
import styles from "./Gallery.module.css";
import { TalkStates } from "./talk.tsx";

const names = [
  "Robin Vale",
  "Ada Moss",
  "Ben Okoro",
  "Cleo Park",
  "Dan Ruiz",
  "Eve Sand",
  "Fay Lind",
  "Gus Hart",
  "Hal Dune",
];
const people: PersonShort[] = names.map((name, at) => ({
  id: `p${at}`,
  name,
  roles: [accessDefaults.roles[at % accessDefaults.roles.length] as Role],
  status: "active",
}));

type Bed = {
  id: string;
  title: string;
  ownerId: string;
  state: "wait" | "block" | "run";
  soil: "sand" | "clay";
};
const beds: Bed[] = [
  ["Raised bed behind the greenhouse", "p0", "wait", "sand"],
  ["Herbs by the door", "p1", "block", "clay"],
  ["Tomatoes", "p0", "run", "clay"],
  ["Pumpkins along the long south wall of the old barn", "p2", "wait", "sand"],
  ["Strawberries", "p3", "run", "sand"],
].map(([title, ownerId, state, soil], at) => ({
  id: `b${at}`,
  title,
  ownerId,
  state,
  soil,
})) as Bed[];

const spec: ViewSpec<Bed> = {
  groups: [
    { value: "state", label: "State" },
    { value: "owner", label: "Owner" },
    { value: "none", label: "None" },
  ],
  orders: [
    { value: "name", label: "Name" },
    { value: "changed", label: "Last change" },
  ],
  filters: [
    {
      key: "state",
      label: "State",
      options: [
        { value: "wait", label: "Waits for a person" },
        { value: "block", label: "Blocked" },
        { value: "run", label: "Agents working" },
      ],
      match: (bed, value) => bed.state === value,
    },
    {
      key: "soil",
      label: "Soil",
      options: [
        { value: "sand", label: "Sand" },
        { value: "clay", label: "Clay" },
      ],
      match: (bed, value) => bed.soil === value,
    },
  ],
};

const ago = (minutes: number) =>
  new Date(Date.now() - minutes * 60_000).toISOString();
const history: AsideEvent[] = [0, 15, 130, 1500, 9000, 20000, 90000].map(
  (minutes, at) => ({
    id: `e${at}`,
    what: `Watered bed ${at + 1}`,
    who: names[at % names.length] as string,
    at: ago(minutes),
  }),
);

const states = [
  "list",
  "loading",
  "empty",
  "no match",
  "error",
  "view only",
  "offline",
  "old data",
  "not saved",
] as const;
type State = (typeof states)[number];

const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
const pick = (values: readonly string[]) =>
  values.map((value) => ({ value, label: value }));

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className={styles.section} aria-label={title}>
      <h2>{title}</h2>
      {children}
    </section>
  );
}

function Asking() {
  const { ask, done } = useParts();
  const question = (run: () => Promise<void> | void) => () =>
    ask({
      title: "Clear the bed?",
      text: "All plants in it are pulled out. The soil stays.",
      confirmLabel: "Clear the bed",
      danger: true,
      run,
    });
  return (
    <Section title="Ask and undo">
      <div className={styles.row}>
        <Button onClick={question(() => done("The bed is clear."))}>Ask</Button>
        <Button onClick={question(() => wait(4000))}>Ask, slow</Button>
        <Button
          onClick={question(async () => {
            await wait(400);
            throw new Error("made up");
          })}
        >
          Ask, fails
        </Button>
        <Button onClick={() => done("The bed moved.", () => done("Back."))}>
          Do, with undo
        </Button>
        <Button
          onClick={() =>
            done("The bed moved.", () => Promise.reject(new Error("made up")))
          }
        >
          Do, undo fails
        </Button>
      </div>
    </Section>
  );
}

function List() {
  const { me } = useParts();
  const [state, setState] = useState<State>("list");
  const view = useView(spec);
  const [scope, setScope] = useScope();
  const all = beds.filter(
    (bed) => scope === "team" || mine(bed, me, bed.state === "wait"),
  );
  const found = all.filter((bed) =>
    bed.title.toLowerCase().includes(view.search.toLowerCase()),
  );
  const shown = found.filter((bed) => view.passes(bed));

  const forced: Partial<ListStateProps> = {
    loading: { total: undefined },
    empty: { total: 0 },
    "no match": { shown: 0 },
    error: { total: undefined, error: "The server does not answer." },
    "view only": { viewOnly: "tickets" as const },
    offline: { offline: true },
    "old data": { error: "The server does not answer." },
    list: {},
    "not saved": {},
  }[state] as Partial<ListStateProps>;

  return (
    <Section title="List">
      <ViewSwitch
        label="State of the list"
        options={pick(states)}
        value={state}
        onValueChange={(next) => setState(next as State)}
      />
      <ListHead
        title="Beds"
        count={`Garden · ${all.length} beds · 2 need you`}
        text="What grows where, and what has to happen next."
        search={{
          label: "Search beds",
          value: view.search,
          onValueChange: view.setSearch,
        }}
        view={<ViewOptions view={view} items={found} />}
        scope={{ value: scope, onChange: setScope }}
        actions={<Button variant="main">New bed</Button>}
        more={[{ label: "Export", onSelect: () => {} }]}
        onRetrySave={state === "not saved" ? () => setState("list") : undefined}
      />
      <ListState
        total={all.length}
        shown={shown.length}
        empty={{
          title: "No beds yet",
          text: "They appear when a garden is planned.",
          action: <Button>Plan a garden</Button>,
        }}
        search={view.search}
        onClear={() => {
          view.clear();
          setState("list");
        }}
        onRetry={() => setState("list")}
        {...forced}
      >
        <ul className={styles.list}>
          {shown.map((bed) => (
            <li key={bed.id}>
              {bed.title} <Technical>· beds/{bed.id}.md</Technical>
            </li>
          ))}
        </ul>
      </ListState>
    </Section>
  );
}

function Owners() {
  const [owner, setOwner] = useState("p0");
  return (
    <Section title="Owner">
      <div className={styles.row}>
        <OwnerMenu
          feature="tickets"
          ownerId={owner}
          item="BED-1"
          people={people}
          onChange={setOwner}
        />
        <OwnerMenu
          feature="tickets"
          ownerId={owner}
          item="BED-2 (saving fails)"
          people={people.slice(0, 4)}
          onChange={() => Promise.reject(new Error("made up"))}
        />
      </div>
      <p>
        Changed <Time at={ago(15)} />, planted <Time at={ago(60 * 24 * 30)} />
      </p>
    </Section>
  );
}

function Panels() {
  const [notSaved, setNotSaved] = useState(true);
  return (
    <Section title="Beside a page">
      <div className={styles.panels}>
        <Aside
          label="Full"
          people={[
            { id: "a", name: "Robin Vale", role: "Owner" },
            { id: "b", name: "Ada Moss", role: "Reviewer" },
          ]}
          history={history}
          links={[
            {
              id: "l",
              title: "BED-12 New soil",
              href: "/tickets/BED-12",
              note: "Waits for this bed",
            },
          ]}
        />
        <Aside label="Empty" people={[]} history={[]} links={[]} />
        <Aside
          label="Not saved"
          history={[]}
          onRetrySave={notSaved ? () => setNotSaved(false) : undefined}
        />
      </div>
    </Section>
  );
}

const noApi = {} as Api;
const connections = {
  online: { online: true, server: true },
  "server away": { online: true, server: false },
  offline: { online: false, server: false },
  "offline, server here": { online: false, server: true },
};

function Connections() {
  const { me } = useParts();
  const [state, setState] = useState("online");
  const draft = useDraft(me.person.id, "gallery", "");
  const session: Session = {
    api: noApi,
    connection: connectionOf({
      ...connections[state as keyof typeof connections],
      alone: me.alone,
    }),
    outbox: new Outbox(noApi, "gallery", () => {}),
    listen: () => () => {},
    last: new Map(),
  };
  const { title, text } = session.connection;
  return (
    <SessionContext value={session}>
      <Section title="Drafts and connection">
        <TextField
          label="A note, kept while you type"
          value={draft.value}
          onChange={(event) => draft.change(event.target.value)}
        />
        <ViewSwitch
          label="Connection"
          options={pick(Object.keys(connections))}
          value={state}
          onValueChange={setState}
        />
        {title && <PageState kind="offline" title={title} text={text ?? ""} />}
        <div className={styles.row}>
          <ActButton variant="main">Yes, plant it</ActButton>
        </div>
      </Section>
    </SessionContext>
  );
}

export function Gallery() {
  const router = useRouter(() => null);
  const asking = useAsking(router.address.split("?", 1)[0] ?? "");
  const [alone, setAlone] = useState(false);
  const [role, setRole] = useState<Role>("owner");
  const start = new URLSearchParams(location.search);
  const [theme, setTheme] = useState(start.get("theme") ?? "system");
  const [size, setSize] = useState(start.get("size") ?? "default");
  useEffect(
    () =>
      applyAppearance({
        theme: theme as Appearance["theme"],
        textSize: size as Appearance["textSize"],
        density: "comfortable",
        reducedMotion: false,
      }),
    [theme, size],
  );

  const me: Me = {
    person: {
      ...(people[0] as PersonShort),
      email: "robin@example.test",
      roles: [role],
      appIds: [],
      revision: 1,
      createdAt: ago(0),
      updatedAt: ago(0),
    },
    alone,
    access: Object.fromEntries(
      accessDefaults.features.map((f) => [f.key, { ...f.default }]),
    ),
  };

  return (
    <PartsContext
      value={{
        me,
        address: router.address,
        go: router.go,
        ask: asking.ask,
        done: asking.done,
      }}
    >
      <main className={styles.page}>
        <div className={styles.row}>
          <h1>Shared parts</h1>
          <ViewSwitch
            label="Theme"
            options={pick(["light", "dark", "system"])}
            value={theme}
            onValueChange={setTheme}
          />
          <ViewSwitch
            label="Text size"
            options={pick(["small", "default", "large"])}
            value={size}
            onValueChange={setSize}
          />
          <ViewSwitch
            label="Role"
            options={accessDefaults.roles.map((value) => ({
              value,
              label: roleNames[value],
            }))}
            value={role}
            onValueChange={(next) => setRole(next as Role)}
          />
          <Switch
            label="Working alone"
            checked={alone}
            onCheckedChange={setAlone}
          />
        </div>
        <Connections />
        <Asking />
        <List />
        <Owners />
        <Panels />
        <TalkStates />
        <DecisionStates />
      </main>
      {asking.element}
    </PartsContext>
  );
}
