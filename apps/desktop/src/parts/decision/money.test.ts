import { expect, it } from "vitest";
import { range } from "./money.ts";

it("rounds an estimate to whole dollars, and never says $0", () => {
  expect(range(4.05, 15.4)).toBe("$4 to $16");
  expect(range(0.2, 2.1)).toBe("up to $3");
  expect(range(0, 0.4)).toBe("up to $1");
  expect(range(3, 3)).toBe("up to $3");
});
