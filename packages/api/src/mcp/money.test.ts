import { describe, expect, test } from "bun:test";

import { amountToCents, centsToAmount, moneyAmount } from "./money";

describe("money for agents", () => {
  test("cents from the API become exact decimal strings with two places", () => {
    expect(centsToAmount(1250)).toBe("12.50");
    expect(centsToAmount(5)).toBe("0.05");
    expect(centsToAmount(0)).toBe("0.00");
    expect(centsToAmount(-150)).toBe("-1.50");
    expect(centsToAmount(123_456_789)).toBe("1234567.89");
  });

  test("decimal strings from agents become integer cents for the API", () => {
    expect(amountToCents("12.50")).toBe(1250);
    expect(amountToCents("12.5")).toBe(1250);
    expect(amountToCents("12")).toBe(1200);
    expect(amountToCents("0.05")).toBe(5);
    expect(amountToCents("-1.50")).toBe(-150);
  });

  test("an amount input accepts at most two decimal places and no other notation", () => {
    for (const valid of ["12.50", "12.5", "12", "0.05", "-1.50"]) {
      expect(moneyAmount.safeParse(valid).success).toBe(true);
    }
    for (const invalid of ["12.345", "1e3", "12,50", "", "$12", "12."]) {
      expect(moneyAmount.safeParse(invalid).success).toBe(false);
    }
  });
});
