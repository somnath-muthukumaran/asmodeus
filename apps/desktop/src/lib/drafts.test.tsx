// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useDraft } from "./drafts.ts";

beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const open = (person = "p1", place = "ticket/t1/note") =>
  renderHook(({ person, place }) => useDraft(person, place, ""), {
    initialProps: { person, place },
  });

it("is there again after a sudden end, letter by letter", () => {
  const first = open();
  expect(first.result.current.found).toBe(false);
  for (const text of ["H", "He", "Hel"]) {
    act(() => first.result.current.change(text));
  }
  // Nothing is closed or left first.
  const next = open();
  expect(next.result.current).toMatchObject({ value: "Hel", found: true });
});

it("belongs to one person, one page and one item", () => {
  const first = open();
  act(() => first.result.current.change("mine"));
  expect(open("p2").result.current.value).toBe("");
  expect(open("p1", "ticket/t2/note").result.current.value).toBe("");
  const moved = open();
  moved.rerender({ person: "p1", place: "ticket/t2/note" });
  expect(moved.result.current).toMatchObject({ value: "", found: false });
  moved.rerender({ person: "p1", place: "ticket/t1/note" });
  expect(moved.result.current).toMatchObject({ value: "mine", found: true });
});

it("goes when it is sent, thrown away or emptied", () => {
  const { result } = open();
  act(() => result.current.change("a"));
  act(() => result.current.clear());
  expect(localStorage).toHaveLength(0);
  act(() => result.current.change("a"));
  act(() => result.current.change(""));
  expect(localStorage).toHaveLength(0);
});

it("keeps the fields of a form", () => {
  const form = () =>
    renderHook(() => useDraft("p1", "idea/new", { title: "", problem: "" }));
  const first = form();
  act(() => first.result.current.change({ title: "Refunds", problem: "" }));
  expect(form().result.current.value.title).toBe("Refunds");
});

it("says when the computer did not keep it, and the text stays", () => {
  const { result } = open();
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new DOMException("full", "QuotaExceededError");
  });
  act(() => result.current.change("a"));
  expect(result.current).toMatchObject({ value: "a", kept: false });
});

it("opens empty when what is kept cannot be read", () => {
  localStorage.setItem("asmodeus.draft.p1.ticket/t1/note", "{");
  expect(open().result.current.value).toBe("");
});
