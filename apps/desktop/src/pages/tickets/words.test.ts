import { describe, expect, it } from "vitest";
import { dayOf, daysPast, inLine, money, partName } from "./words.ts";

describe("words", () => {
  it("never shows 0 for an amount that is not known", () => {
    expect(money(9.4, 20)).toBe("$9.40 of $20");
    expect(money(undefined, 20)).toBe("limit $20");
    expect(money(undefined, undefined)).toBeUndefined();
    expect(money(0.001, undefined)).toBe("under $0.01");
  });

  it("writes dates and counts the days since", () => {
    const today = new Date(2026, 2, 10, 23, 0);
    expect(dayOf("2026-03-09", today)).toBe("9 Mar");
    expect(dayOf("2027-01-02", today)).toBe("2 Jan 2027");
    expect(daysPast("2026-03-10", today)).toBe(0);
    expect(daysPast("2026-03-08", today)).toBe(2);
  });

  it("keeps short names and unknown parts", () => {
    expect(partName("BE")).toBe("Backend");
    expect(partName("API")).toBe("API");
    expect(inLine("API is down")).toBe("API is down");
  });
});
