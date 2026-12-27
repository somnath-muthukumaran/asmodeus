// Attached files over a real connection: progress, stop, and who may read them.
import type { Attachment } from "@asmodeus/contracts";
import { expect, test } from "../fixtures.ts";

test("a file is sent with progress, can be stopped, and follows its item", async ({
  as,
}) => {
  const { page, url, session } = await as("priya");
  const result = await page.evaluate(
    async ([url, secret]) => {
      const path = "/src/app/api.ts";
      const { createApi } = (await import(
        path
      )) as typeof import("../../apps/desktop/src/app/api.ts");
      const api = createApi(url as string, secret as string);
      const me = await api.request<{ person: { id: string } }>("/me");
      const place = `itemKind=person&itemId=${me.person.id}&forAgent=false`;
      const file = new Blob([new Uint8Array(20 * 1024 * 1024)]);
      const seen: number[] = [];
      const kept = await api.upload<Attachment>(
        `/attachments?${place}&name=${encodeURIComponent("ä b.pdf")}`,
        file,
        (percent) => seen.push(percent),
        new AbortController().signal,
      );
      const stop = new AbortController();
      const stopped = await api
        .upload(
          `/attachments?${place}&name=b.pdf`,
          file,
          () => stop.abort(),
          stop.signal,
        )
        .then(
          () => false,
          () => stop.signal.aborted,
        );
      const wrong = await api
        .request("/attachments/link", {
          method: "POST",
          body: {
            itemKind: "person",
            itemId: me.person.id,
            link: "refunds",
            forAgent: true,
          },
        })
        .catch((reason: Error) => reason.message);
      return { kept, last: seen.at(-1), stopped, wrong, place };
    },
    [url, session],
  );
  expect(result.kept).toMatchObject({ name: "ä b.pdf", forAgent: false });
  expect(result.last).toBe(100);
  expect(result.stopped).toBe(true);
  expect(result.wrong).toContain("figma.com/file/… or PAY-131");

  const get = (path: string) =>
    fetch(url + path, { headers: { Authorization: `Bearer ${session}` } });
  // Stopped at once, the second one may still have arrived completely.
  const list = await get(`/attachments?${result.place}`);
  const names = ((await list.json()) as Attachment[]).map((one) => one.name);
  expect(names[0]).toBe("ä b.pdf");
  const file = await get(`/attachments/${result.kept.id}/file`);
  expect((await file.arrayBuffer()).byteLength).toBe(20 * 1024 * 1024);
});
