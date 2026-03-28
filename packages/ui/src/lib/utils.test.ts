import { describe, expect, it } from "bun:test";

import { formatPrice, getElapsedTime } from "./utils";

describe("formatPrice", () => {
  it("S6 — formats 1500 cents as '15.00'", () => {
    expect(formatPrice(1500)).toBe("15.00");
  });

  it("S7 — formats 0 cents as '0.00'", () => {
    expect(formatPrice(0)).toBe("0.00");
  });

  it("formats odd values with two decimals", () => {
    expect(formatPrice(199)).toBe("1.99");
    expect(formatPrice(1050)).toBe("10.50");
    expect(formatPrice(100)).toBe("1.00");
  });

  it("returns a string", () => {
    expect(typeof formatPrice(500)).toBe("string");
  });
});

describe("getElapsedTime", () => {
  const minutesAgo = (minutes: number): Date => {
    const d = new Date();
    d.setMinutes(d.getMinutes() - minutes);
    return d;
  };

  it("S9 — returns minutes format for 25 minutes", () => {
    expect(getElapsedTime(minutesAgo(25))).toBe("25 min");
  });

  it("S10 — returns hours+minutes format for 90 minutes", () => {
    expect(getElapsedTime(minutesAgo(90))).toBe("1h 30m");
  });

  it("returns 'Ahora' for less than 1 minute", () => {
    expect(getElapsedTime(new Date())).toBe("Ahora");
  });

  it("accepts a string date", () => {
    const d = minutesAgo(10);
    expect(getElapsedTime(d.toISOString())).toBe("10 min");
  });

  it("returns only hours when no remaining minutes", () => {
    expect(getElapsedTime(minutesAgo(120))).toBe("2h 0m");
  });
});
