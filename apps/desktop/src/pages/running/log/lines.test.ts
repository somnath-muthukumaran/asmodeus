import { describe, expect, it } from "vitest";
import { plainText, shortened } from "./lines.ts";

describe("the text of a log", () => {
  it("loses what a terminal would draw with", () => {
    expect(
      plainText(
        "\x1b]0;title\x07\x1b[1;32mok\x1b[0m\r\n\x1b[2Kdone\x07\tend\x1b(B",
      ),
    ).toBe("ok\ndone\tend");
  });

  it("is left as it is when it is short", () => {
    expect(shortened("a\nb")).toBeUndefined();
  });
});
