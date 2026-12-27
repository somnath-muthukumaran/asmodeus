// @vitest-environment jsdom
import type { PersonShort, Role } from "@asmodeus/contracts";
import { screen, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../app/api.ts";
import { person, start } from "../app/testserver.ts";
import { Aside, type AsideEvent } from "./Aside.tsx";
import { show, wait } from "./harness.tsx";
import { OwnerMenu, type OwnerMenuProps } from "./OwnerMenu.tsx";
import { Time, when } from "./time.tsx";

const button = (name: string | RegExp) => screen.getByRole("button", { name });
const region = (name: string) => screen.getByRole("region", { name });
/** What is read: without the initials of the pictures. */
const text = (element: Element) => {
  const copy = element.cloneNode(true) as Element;
  for (const hidden of copy.querySelectorAll('[aria-hidden="true"]')) {
    hidden.remove();
  }
  return copy.textContent;
};
const rows = (name: string) =>
  within(region(name)).getAllByRole("listitem").map(text);

beforeEach(() => start("/tickets"));

describe("beside a page", () => {
  const history: AsideEvent[] = Array.from({ length: 7 }, (_, at) => ({
    id: `e${at}`,
    what: `Step ${at}`,
    who: "Ada",
    at: new Date(Date.now() - (7 - at) * 60_000).toISOString(),
  }));
  const full = (
    <Aside
      people={[{ id: "a", name: "Ada Moss", role: "Owner" }]}
      history={history}
      links={[{ id: "l", title: "BED-2 New soil", href: "/tickets/BED-2" }]}
    />
  );

  it("shows people, what happened newest first, and links", async () => {
    const user = userEvent.setup();
    show(full);
    screen.getByRole("complementary", { name: "Details" });
    expect(rows("People")).toEqual(["Ada MossOwner"]);
    expect(rows("Recent")).toHaveLength(5);
    expect(rows("Recent")[0]).toBe("Step 6Ada · 1 min ago");
    expect(
      screen.getByRole("link", { name: "BED-2 New soil" }).getAttribute("href"),
    ).toBe("/tickets/BED-2");
    button("Show more").focus();
    await user.keyboard("{Enter}");
    expect(rows("Recent")).toHaveLength(7);
    expect(screen.queryByRole("button", { name: "Show more" })).toBeNull();
  });

  it("says what each empty block is missing", () => {
    show(<Aside people={[]} history={[]} links={[]} />);
    screen.getByText("No people yet.");
    screen.getByText("Nothing has happened yet.");
    screen.getByText("Nothing is linked.");
  });

  it("hides People working alone", () => {
    show(full, person(["owner"], { alone: true }));
    expect(screen.queryByRole("region", { name: "People" })).toBeNull();
    region("Recent");
  });

  it("offers to save again", async () => {
    const onRetry = vi.fn();
    show(<Aside onRetrySave={onRetry} />);
    await userEvent.click(button("Try again"));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});

describe("the owner", () => {
  const of = (
    id: string,
    name: string,
    role: Role,
    status: PersonShort["status"] = "active",
  ): PersonShort => ({ id, name, roles: [role], status });
  const people = [
    of("p1", "Robin Vale", "developer"),
    of("p2", "Ada Moss", "lead"),
    of("p3", "Ben Okoro", "qa"),
    of("p4", "Gone Away", "lead", "deactivated"),
  ];
  const menu = (props: Partial<OwnerMenuProps> = {}) => (
    <OwnerMenu
      feature="tickets"
      ownerId="p1"
      item="BED-1"
      people={people}
      onChange={() => {}}
      {...props}
    />
  );
  const offered = () =>
    within(screen.getByRole("dialog", { name: "Owner of BED-1" }))
      .getAllByRole("button")
      .filter((b) => b.hasAttribute("aria-pressed"))
      .map(text);
  const developer = person(["developer"]);

  it("is hidden working alone", () => {
    const view = show(menu(), person(["owner"], { alone: true }));
    expect(view.container.textContent).toBe("");
  });

  it("is only shown to who may not change it", () => {
    show(menu({ ownerId: "p2" }), developer);
    screen.getByText("Ada Moss");
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("offers the active people who could change the item", async () => {
    show(menu({ feature: "designs" }), person(["owner"]));
    await userEvent.click(button("Owner Robin Vale"));
    // Robin stays, being the owner. A role with View may own what it owns.
    expect(offered()).toEqual([
      "Robin Vale (you) Developer",
      "Ada Moss Lead",
      "Ben Okoro QA",
    ]);
  });

  it("takes a stricter rule, and keeps the owner in the list", async () => {
    show(menu({ canOwn: (p) => p.roles.includes("lead") }), developer);
    await userEvent.click(button("Owner Robin Vale"));
    expect(offered()).toEqual(["Robin Vale (you) Developer", "Ada Moss Lead"]);
  });

  it("changes at once by keyboard and offers Undo, once", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    // Their own item: View is enough to hand it over.
    show(menu({ onChange }), developer);
    await user.tab();
    await user.keyboard("{Enter}");
    await user.keyboard("{ArrowDown}{Enter}");
    await wait();
    expect(onChange.mock.calls).toEqual([["p2"]]);
    await screen.findAllByText("Ada Moss owns BED-1 now.");
    await user.dblClick(button("Undo"));
    await wait();
    expect(onChange.mock.calls).toEqual([["p2"], ["p1"]]);
  });

  it("says when the change was not saved, without Undo", async () => {
    const onChange = () =>
      Promise.reject(new ApiError("conflict", "It has moved on."));
    show(menu({ onChange }));
    await userEvent.click(button("Owner Robin Vale"));
    await userEvent.click(button(/Ada Moss/));
    await screen.findAllByText("Not saved. It has moved on.");
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
  });

  it("has a field to filter more than seven", async () => {
    const many = Array.from({ length: 8 }, (_, at) =>
      of(`p${at + 1}`, `Person ${at + 1}`, "lead"),
    );
    show(menu({ people: many }));
    await userEvent.click(button("Owner Person 1"));
    await userEvent.type(
      screen.getByRole("searchbox", { name: "Find a person" }),
      "8",
    );
    expect(offered()).toEqual(["Person 8 Lead"]);
  });
});

describe("times", () => {
  const now = new Date(2026, 11, 27, 14, 0);
  it.each([
    [new Date(2026, 11, 27, 13, 59, 30), "just now"],
    [new Date(2026, 11, 27, 14, 1), "just now"],
    [new Date(2026, 11, 27, 13, 45), "15 min ago"],
    [new Date(2026, 11, 27, 12, 0), "2 h ago"],
    [new Date(2026, 11, 26, 20, 0), "yesterday"],
    [new Date(2026, 11, 9, 9, 0), "9 Dec"],
    [new Date(2025, 11, 9, 9, 0), "9 Dec 2025"],
  ])("says %s as %s", (at, text) => {
    expect(when(at, now)).toBe(text);
  });

  it("has the exact time as its title", () => {
    const at = new Date(2026, 0, 5, 9, 7).toISOString();
    show(<Time at={at} />);
    const time = document.querySelector("time");
    expect(time?.title).toBe("5 Jan 2026, 09:07");
    expect(time?.dateTime).toBe(at);
  });
});
