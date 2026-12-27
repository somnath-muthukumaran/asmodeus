// @vitest-environment jsdom
import type { Attachment } from "@asmodeus/contracts";
import { Files } from "@asmodeus/ui";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it } from "vitest";
import { type Api, ApiError } from "../app/api.ts";
import { useFiles } from "./useFiles.ts";

type Upload = {
  path: string;
  file: File;
  progress: (percent: number) => void;
  signal: AbortSignal;
  done: (one: Attachment) => void;
  failed: (reason: unknown) => void;
};
let uploads: Upload[];
let asked: { method: string; path: string; body: unknown }[];
let list: Attachment[];
let no: Error | undefined;

const one = (id: string, part: Partial<Attachment> = {}) =>
  ({
    id,
    itemKind: "idea",
    itemId: "i1",
    kind: "file",
    name: `${id}.pdf`,
    size: 2_200_000,
    forAgent: true,
    ...part,
  }) as Attachment;

const api = {
  request: async (
    path: string,
    { method = "GET", body }: { method?: string; body?: unknown } = {},
  ) => {
    asked.push({ method, path, body });
    if (no) throw no;
    if (method === "GET") return list;
    if (method === "PATCH")
      return { ...one(path.split("/").at(-1) ?? ""), ...(body as object) };
    if (method === "POST")
      return one("link", {
        kind: "link",
        name: (body as { link: string }).link,
      });
    return undefined;
  },
  upload: (
    path: string,
    file: File,
    progress: Upload["progress"],
    signal: AbortSignal,
  ) =>
    new Promise((done, failed) => {
      uploads.push({ path, file, progress, signal, done, failed });
      signal.addEventListener("abort", () => failed(signal.reason));
    }),
} as unknown as Api;

function Item({ id = "i1" }: { id?: string }) {
  const { loaded, busy, error, reload, ...files } = useFiles(api, "idea", id);
  return (
    <>
      <Files {...files} />
      <output>{busy ? "busy" : loaded ? "ready" : (error ?? "loading")}</output>
    </>
  );
}

const show = async (id?: string) => {
  const page = render(<Item {...(id && { id })} />);
  await act(async () => {});
  return page;
};
const drop = (...files: File[]) =>
  act(async () => {
    fireEvent.drop(screen.getByRole("region", { name: "Files" }), {
      dataTransfer: { files, types: ["Files"] },
    });
  });
const sized = (name: string, size: number) => {
  const file = new File(["x"], name);
  Object.defineProperty(file, "size", { value: size });
  return file;
};
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const press = (name: string) => userEvent.setup().click(button(name));

/** The look for a stopped file that arrived all the same is over. */
const tidied = () => act(() => new Promise((done) => setTimeout(done, 1100)));

beforeEach(() => {
  uploads = [];
  asked = [];
  list = [];
  no = undefined;
});
afterEach(cleanup);

it("refuses 26 MB before anything is sent, and sends the others", async () => {
  await show();
  await drop(
    sized("film.mov", 26 * 1024 * 1024),
    sized("notes.txt", 25 * 1024 * 1024),
  );
  expect(screen.getByRole("alert").textContent).toContain("larger than 25 MB");
  expect(uploads.map((u) => u.file.name)).toEqual(["notes.txt"]);
  expect(screen.getByText("2 items · 1 read by the agent")).toBeTruthy();
  expect(screen.getAllByRole("switch")).toHaveLength(1);
  await press("Remove film.mov");
  expect(screen.queryByText("film.mov")).toBeNull();
  expect(asked.filter((a) => a.method !== "GET")).toEqual([]);
});

it("shows how far it is, and what the server kept", async () => {
  await show();
  await drop(sized("a&b.pdf", 10));
  expect(uploads[0]?.path).toBe(
    "/attachments?itemKind=idea&itemId=i1&name=a%26b.pdf&forAgent=true",
  );
  act(() => uploads[0]?.progress(42.4));
  expect(screen.getByRole("progressbar").getAttribute("aria-valuetext")).toBe(
    "42 %",
  );
  expect(document.querySelector("output")?.textContent).toBe("busy");
  await act(async () => uploads[0]?.done(one("k1", { name: "a&b.pdf" })));
  expect(screen.queryByRole("progressbar")).toBeNull();
  expect(screen.getByText("PDF · 2.1 MB")).toBeTruthy();
  expect(screen.getByText("1 item · 1 read by the agent")).toBeTruthy();
});

it("takes a pasted picture and a chosen file", async () => {
  await show();
  const picture = sized("image.png", 10);
  await act(async () => {
    fireEvent.paste(button(/Drop files here/), {
      clipboardData: { files: [picture] },
    });
  });
  const input = document.querySelector<HTMLInputElement>("input[type=file]");
  await userEvent.setup().upload(input as HTMLInputElement, sized("b.csv", 10));
  expect(uploads.map((u) => u.file.name)).toEqual(["image.png", "b.csv"]);
});

it("stops one that is on its way", async () => {
  await show();
  await drop(sized("a.pdf", 10));
  act(() => uploads[0]?.progress(10));
  await press("Stop a.pdf");
  expect(uploads[0]?.signal.aborted).toBe(true);
  expect(screen.queryByText("a.pdf")).toBeNull();
  expect(document.activeElement).toBe(button(/Drop files here/));
  await tidied();
});

it("sends again after a failure, and shows it once", async () => {
  await show();
  await drop(sized("a.pdf", 10));
  await act(async () => uploads[0]?.failed(new TypeError("gone")));
  expect(screen.getByRole("alert").textContent).toContain(
    "The server does not answer.",
  );
  await press("Try again: a.pdf");
  await act(async () => uploads[1]?.done(one("k1", { name: "a.pdf" })));
  await drop(sized("a.pdf", 10));
  await act(async () => uploads[2]?.done(one("k1", { name: "a.pdf" })));
  expect(screen.getAllByText("a.pdf")).toHaveLength(1);
});

it("changes what the agent may read only when the server has kept it", async () => {
  list = [one("k1")];
  await show();
  const box = () => screen.getByRole("switch", { name: "Agent reads k1.pdf" });
  no = new ApiError("not_allowed", "Your role cannot change this.");
  await userEvent.setup().click(box());
  expect(box().getAttribute("aria-checked")).toBe("true");
  expect(screen.getByRole("alert").textContent).toContain(
    "Your role cannot change this.",
  );
  no = undefined;
  await userEvent.setup().click(box());
  expect(box().getAttribute("aria-checked")).toBe("false");
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.getByText("1 item · 0 read by the agent")).toBeTruthy();
});

it("keeps a wrong link in the field with an example of a right one", async () => {
  await show();
  const field = screen.getByRole("textbox", { name: "Link" });
  no = new ApiError("invalid", "Not a web address, such as figma.com/file/….");
  await userEvent.setup().type(field, "refunds{Enter}");
  expect((field as HTMLInputElement).value).toBe("refunds");
  expect(
    document.getElementById(field.getAttribute("aria-describedby") ?? "")
      ?.textContent,
  ).toContain("figma.com");
  no = undefined;
  await userEvent.setup().type(field, ".com{Enter}");
  expect((field as HTMLInputElement).value).toBe("");
  expect(screen.getByText("refunds.com")).toBeTruthy();
});

it("removes, also what somebody else removed first", async () => {
  list = [one("k1"), one("k2")];
  await show();
  await press("Remove k1.pdf");
  expect(asked.at(-1)).toMatchObject({
    method: "DELETE",
    path: "/attachments/k1",
  });
  no = new ApiError("not_found", "It is gone.");
  await press("Remove k2.pdf");
  expect(screen.queryByRole("list")).toBeNull();
});

it("lets a file go on to the item that was left, and does not show it here", async () => {
  const page = await show();
  await drop(sized("a.pdf", 10));
  page.rerender(<Item id="i2" />);
  await act(async () => {});
  expect(uploads[0]?.signal.aborted).toBe(false);
  await act(async () => uploads[0]?.done(one("k1", { name: "a.pdf" })));
  expect(screen.queryByText("a.pdf")).toBeNull();
});

it("removes a stopped file that arrived all the same, and no other", async () => {
  list = [one("k1", { name: "a.pdf", size: 10 })];
  await show();
  await drop(sized("a.pdf", 10));
  await press("Stop a.pdf");
  list = [...list, one("k2", { name: "a.pdf", size: 10 }), one("k3")];
  await tidied();
  expect(asked.filter((a) => a.method === "DELETE").map((a) => a.path)).toEqual(
    ["/attachments/k2"],
  );
});

it("says that the list did not load", async () => {
  no = new TypeError("gone");
  await show();
  expect(
    screen.getByText("The server does not answer. Try again."),
  ).toBeTruthy();
});
