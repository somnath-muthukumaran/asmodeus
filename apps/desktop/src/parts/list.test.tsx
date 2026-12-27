// @vitest-environment jsdom
import { screen, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { person, start, table } from "../app/testserver.ts";
import { frame, robin, run, show, wait } from "./harness.tsx";
import { ListHead } from "./ListHead.tsx";
import { ListState, type ListStateProps } from "./ListState.tsx";
import { mine, useScope } from "./scope.ts";
import { Technical } from "./technical.tsx";
import { ViewOptions } from "./ViewOptions.tsx";
import { useView, type ViewSpec } from "./view.ts";

type Bed = { name: string; state: string; soil: string };
const beds: Bed[] = [
  { name: "one", state: "wait", soil: "sand" },
  { name: "two", state: "wait", soil: "clay" },
  { name: "three", state: "block", soil: "sand" },
  { name: "four", state: "run", soil: "clay" },
];
const spec: ViewSpec<Bed> = {
  groups: [
    { value: "release", label: "Releases" },
    { value: "owner", label: "Owner" },
  ],
  orders: [
    { value: "name", label: "Name" },
    { value: "new", label: "Newest" },
  ],
  filters: [
    {
      key: "state",
      label: "State",
      options: [
        { value: "wait", label: "Waiting" },
        { value: "block", label: "Blocked" },
        { value: "run", label: "Working" },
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

function Beds() {
  const view = useView(spec);
  const found = beds.filter((bed) => bed.name.includes(view.search));
  const shown = found.filter((bed) => view.passes(bed));
  return (
    <>
      <ListHead
        title="Beds"
        count="Garden · 4 beds · 2 need you"
        text="What grows where."
        search={{
          label: "Search beds",
          value: view.search,
          onValueChange: view.setSearch,
        }}
        view={<ViewOptions view={view} items={found} />}
      />
      <p data-testid="view">
        {view.group} {view.order}
      </p>
      <ListState
        total={beds.length}
        shown={shown.length}
        empty={{ title: "No beds" }}
        search={view.search}
        onClear={view.clear}
      >
        <ul aria-label="Beds">
          {shown.map((bed) => (
            <li key={bed.name}>{bed.name}</li>
          ))}
        </ul>
      </ListState>
    </>
  );
}

const button = (name: string | RegExp) => screen.getByRole("button", { name });
const item = (name: string | RegExp) =>
  screen.getByRole("menuitemcheckbox", { name });
const rows = () =>
  within(screen.getByRole("list", { name: "Beds" }))
    .getAllByRole("listitem")
    .map((li) => li.textContent);
const openView = () => userEvent.click(button(/^View/));
const close = () => userEvent.keyboard("{Escape}");

beforeEach(() => start("/tickets"));

describe("the head of a list", () => {
  it("has the title, the count, the line below and a search that can be cleared", async () => {
    const user = userEvent.setup();
    show(<Beds />);
    screen.getByRole("heading", { level: 1, name: "Beds" });
    screen.getByText("Garden · 4 beds · 2 need you");
    screen.getByText("What grows where.");
    const field = screen.getByRole("searchbox", { name: "Search beds" });
    await user.type(field, "tw");
    expect(rows()).toEqual(["two"]);
    expect(location.search).toBe("?q=tw");
    await user.click(button("Clear search"));
    expect(rows()).toHaveLength(4);
    expect(location.search).toBe("");
  });

  it("has more actions and a save that can be tried again, by keyboard", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    const onRetry = vi.fn();
    show(
      <ListHead
        title="Beds"
        more={[{ label: "Export", onSelect }]}
        onRetrySave={onRetry}
      />,
    );
    screen.getByText("Not saved.");
    await user.tab();
    await user.keyboard("{Enter}");
    expect(onRetry).toHaveBeenCalledTimes(1);
    await user.tab();
    await user.keyboard("{Enter}");
    await user.keyboard("{Enter}");
    expect(onSelect).toHaveBeenCalledTimes(1);
  });
});

describe("Mine and Team", () => {
  function List({ name, standard }: { name: string; standard?: "mine" }) {
    const [scope, setScope] = useScope(standard);
    return (
      <section aria-label={name}>
        <ListHead title={name} scope={{ value: scope, onChange: setScope }} />
        <p>{scope}</p>
      </section>
    );
  }
  const two = (
    <>
      <List name="Tickets" />
      <List name="Runs" standard="mine" />
    </>
  );
  const region = (name: string) => screen.getByRole("region", { name });
  const radio = (list: string, name: string) =>
    within(region(list)).getByRole("radio", { name });
  const checked = (list: string) =>
    ["Mine", "Team"].find(
      (name) => radio(list, name).getAttribute("aria-checked") === "true",
    );

  it("is one choice for all lists, kept for each person", async () => {
    const user = userEvent.setup();
    const view = show(two);
    expect([checked("Tickets"), checked("Runs")]).toEqual(["Team", "Mine"]);
    await user.click(radio("Tickets", "Mine"));
    expect([checked("Tickets"), checked("Runs")]).toEqual(["Mine", "Mine"]);
    await user.click(radio("Runs", "Team"));
    expect([checked("Tickets"), checked("Runs")]).toEqual(["Team", "Team"]);
    view.unmount();

    const again = show(two);
    expect([checked("Tickets"), checked("Runs")]).toEqual(["Team", "Team"]);
    again.as(person(["owner"], { id: "p2" }));
    expect([checked("Tickets"), checked("Runs")]).toEqual(["Team", "Mine"]);
  });

  it("is hidden working alone, and then everything shows", () => {
    show(two, person(["owner"], { alone: true }));
    expect(screen.queryByRole("radio")).toBeNull();
    expect(screen.getAllByText("team")).toHaveLength(2);
  });

  it("means: owned by the person, or waiting for them", () => {
    expect(mine({ ownerId: "p1" }, robin, false)).toBe(true);
    expect(mine({ ownerId: "p2" }, robin, true)).toBe(true);
    expect(mine({ ownerId: "p2" }, robin, false)).toBe(false);
  });
});

describe("the view menu", () => {
  it("counts each filter given the other groups", async () => {
    show(<Beds />);
    await openView();
    item("Waiting 2");
    item("Sand 2");
    await userEvent.click(item("Sand 2"));
    // The other group narrows these, but its own do not narrow each other.
    item("Waiting 1");
    item("Blocked 1");
    item("Working 0");
    item("Sand 2");
    item("Clay 2");
    await userEvent.click(item("Waiting 1"));
    item("Sand 1");
    item("Clay 1");
    await userEvent.click(item("Blocked 1"));
    await close();
    // Inside a group any, between groups all.
    expect(rows()).toEqual(["one", "three"]);
    button("View· Releases, 3 filters");
  });

  it("clears all filters at once, and offers it only then", async () => {
    show(<Beds />);
    await openView();
    expect(screen.queryByRole("menuitem")).toBeNull();
    await userEvent.click(item("Waiting 2"));
    await userEvent.click(item("Sand 1"));
    await userEvent.click(
      screen.getByRole("menuitem", { name: "Clear filters" }),
    );
    expect(screen.queryByRole("menuitem")).toBeNull();
    expect(location.search).toBe("");
  });

  it("works by keyboard, and groups and orders", async () => {
    const user = userEvent.setup();
    show(<Beds />);
    button("View· Releases").focus();
    await user.keyboard("{Enter}");
    await user.keyboard("{ArrowDown}{Enter}{ArrowDown}{ArrowDown}{Enter}");
    await close();
    expect(screen.getByTestId("view").textContent).toBe("owner new");
    expect(location.search).toBe("?group=owner&order=new");
  });

  it("is kept in the address, so that Back brings it back", async () => {
    show(<Beds />);
    await openView();
    await userEvent.click(item("Waiting 2"));
    await userEvent.click(item("Sand 1"));
    await close();
    const kept = "/tickets?f.state=wait&f.soil=sand";
    expect(location.pathname + location.search).toBe(kept);
    await run(() => frame.go("/inbox"));
    expect(rows()).toHaveLength(4);
    await run(() => history.back());
    await wait();
    expect(location.pathname + location.search).toBe(kept);
    expect(rows()).toEqual(["one"]);
  });

  it("ignores what it does not know in an address", () => {
    start(
      "/tickets?group=colour&order=&f.state=gone&f.state=run&f.smell=x&x=1",
    );
    show(<Beds />);
    expect(screen.getByTestId("view").textContent).toBe("release name");
    expect(rows()).toEqual(["four"]);
    button("View· Releases, 1 filter");
  });

  it("says what was searched when nothing matches, and clears all", async () => {
    start("/tickets?q=zz&f.state=wait&group=owner");
    show(<Beds />);
    screen.getByRole("heading", { name: "Nothing matches “zz”" });
    await userEvent.click(button("Clear search and filters"));
    expect(rows()).toHaveLength(4);
    expect(location.search).toBe("?group=owner");
  });

  it("switches technical details, remembered for each person", async () => {
    const pages = (
      <>
        <Beds />
        <Technical>beds/one.md</Technical>
      </>
    );
    const view = show(pages);
    expect(screen.queryByText("beds/one.md")).toBeNull();
    await openView();
    await userEvent.click(item(/Technical details.*remembered for you/));
    screen.getByText("beds/one.md");
    await close();
    view.unmount();
    const again = show(pages);
    screen.getByText("beds/one.md");
    again.as(person(["owner"], { id: "p2" }));
    expect(screen.queryByText("beds/one.md")).toBeNull();
  });
});

describe("the states of a list", () => {
  const list = (props: Partial<ListStateProps>) => (
    <ListState empty={{ title: "No beds yet", text: "Plan one." }} {...props}>
      <p>The beds</p>
    </ListState>
  );

  it("is loading until the number is known", () => {
    show(list({}));
    screen.getByText("Loading…");
    expect(screen.queryByText("The beds")).toBeNull();
  });

  it("says why it did not load, and tries again by keyboard", async () => {
    const user = userEvent.setup();
    const onRetry = vi.fn();
    show(list({ error: "The server does not answer.", onRetry }));
    expect(screen.getByRole("alert").textContent).toContain(
      "The server does not answer.",
    );
    await user.tab();
    await user.keyboard("{Enter}");
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("says what is empty", () => {
    show(list({ total: 0 }));
    screen.getByRole("heading", { name: "No beds yet" });
    screen.getByText("Plan one.");
  });

  it("keeps loading rather than empty while a new answer comes", () => {
    show(list({ total: 0, loading: true }));
    screen.getByText("Loading…");
  });

  it("names who can change it, from the table, and never alone", () => {
    const access = table();
    access.tickets = { lead: "edit", developer: "view" };
    const me = person(["developer"], { access });
    const view = show(list({ total: 1, viewOnly: "tickets" }), me);
    screen.getByText("View only");
    screen.getByText("The Owner or the Lead can change this.");
    screen.getByText("The beds");
    view.as(person(["developer"], { access, alone: true }));
    expect(screen.queryByText("View only")).toBeNull();
    screen.getByText("The beds");
  });

  it("keeps what was loaded when offline or when a new load fails", () => {
    const view = show(
      list({ total: 1, offline: true, error: "The server does not answer." }),
    );
    screen.getByText("No connection");
    screen.getByText("The beds");
    view.unmount();
    show(list({ total: 1, error: "The server does not answer." }));
    screen.getByText("Not up to date");
    screen.getByText("The beds");
  });
});
