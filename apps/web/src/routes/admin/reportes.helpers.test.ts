import { afterEach, describe, expect, it, setSystemTime } from "bun:test";

import {
  getDefaultDateRange,
  formatCostStatus,
  formatChartTooltip,
  formatCurrency,
  formatHour,
  formatNumber,
  formatSignedQuantity,
  getDefaultPeriodB,
  isInventoryReportTab,
  transformHourlyData,
  transformTopProductsData,
} from "./reportes.helpers";
import type { HourlyRevenue, TopProduct } from "./reportes.helpers";

const DOLLAR_RE = /^\$/;
const DOLLAR_ZERO_RE = /^\$0/;

// ── formatHour ────────────────────────────────────────────────────────────

describe("formatHour", () => {
  it("pads single-digit hours with leading zero", () => {
    expect(formatHour(0)).toBe("00:00");
    expect(formatHour(9)).toBe("09:00");
  });

  it("formats two-digit hours correctly", () => {
    expect(formatHour(14)).toBe("14:00");
    expect(formatHour(23)).toBe("23:00");
  });
});

// ── formatNumber ──────────────────────────────────────────────────────────

describe("formatNumber", () => {
  it("formats small numbers without separator", () => {
    const result = formatNumber(42);
    expect(result).toBe("42");
  });
});

// ── formatCurrency ────────────────────────────────────────────────────────

describe("formatCurrency", () => {
  it("prepends dollar sign", () => {
    expect(formatCurrency(0)).toMatch(DOLLAR_RE);
  });

  it("formats zero cents starting with $0", () => {
    expect(formatCurrency(0)).toMatch(DOLLAR_ZERO_RE);
  });
});

// ── getDefaultPeriodB ─────────────────────────────────────────────────────

describe("getDefaultDateRange", () => {
  afterEach(() => {
    setSystemTime();
  });

  it("ends on the store's business date, not the UTC date", () => {
    // 22:00 on March 9 in Bogota is already March 10 in UTC
    setSystemTime(new Date("2026-03-10T03:00:00.000Z"));

    expect(getDefaultDateRange()).toEqual({
      dateFrom: "2026-03-03",
      dateTo: "2026-03-09",
    });
  });

  it("covers the last seven business days across a month boundary", () => {
    setSystemTime(new Date("2026-03-02T15:00:00.000Z"));

    expect(getDefaultDateRange()).toEqual({
      dateFrom: "2026-02-24",
      dateTo: "2026-03-02",
    });
  });
});

describe("getDefaultPeriodB", () => {
  it("returns period B that ends the day before period A starts", () => {
    const result = getDefaultPeriodB("2026-01-08", "2026-01-14");
    // Period A is 7 days (Jan 8–14), so Period B should be 7 days ending Jan 7
    expect(result.dateTo).toBe("2026-01-07");
  });

  it("period B does not overlap with period A", () => {
    const result = getDefaultPeriodB("2026-01-08", "2026-01-14");
    const aFrom = new Date("2026-01-08");
    const bTo = new Date(result.dateTo);
    expect(bTo < aFrom).toBe(true);
  });
});

// ── transformHourlyData ───────────────────────────────────────────────────

describe("transformHourlyData", () => {
  it("transforms 24-hour array into recharts-ready format", () => {
    const input: HourlyRevenue[] = Array.from({ length: 24 }, (_, hour) => ({
      hour,
      orderCount: hour === 12 ? 3 : 0,
      totalRevenue: hour === 12 ? 45_000 : 0,
    }));

    const result = transformHourlyData(input);
    expect(result).toHaveLength(24);
    expect(result[0]?.hourLabel).toBe("00:00");
    expect(result[12]?.hourLabel).toBe("12:00");
    expect(result[12]?.totalRevenue).toBe(45_000);
    expect(result[12]?.orderCount).toBe(3);
  });

  it("preserves zero-value hours", () => {
    const input: HourlyRevenue[] = Array.from({ length: 24 }, (_, hour) => ({
      hour,
      orderCount: 0,
      totalRevenue: 0,
    }));

    const result = transformHourlyData(input);
    expect(result.every((d) => d.totalRevenue === 0)).toBe(true);
  });
});

// ── transformTopProductsData ──────────────────────────────────────────────

const makeProducts = (n: number): TopProduct[] =>
  Array.from({ length: n }, (_, i) => ({
    productId: `prod-${i}`,
    productName: `Producto ${i + 1}`,
    categoryName: "Bebidas",
    totalQuantity: n - i,
    totalRevenue: (n - i) * 1000,
  }));

describe("transformTopProductsData", () => {
  it("limits to 10 products", () => {
    const result = transformTopProductsData(makeProducts(15));
    expect(result).toHaveLength(10);
  });

  it("reverses order for horizontal bar chart (smallest at top)", () => {
    const input = makeProducts(5);
    // input[0] has qty=5 (highest), input[4] has qty=1 (lowest)
    const result = transformTopProductsData(input);
    // After reverse, last item (lowest qty) should be first
    expect(result[0]?.name).toBe("Producto 5");
    expect(result[4]?.name).toBe("Producto 1");
  });

  it("maps fields to recharts shape", () => {
    const input: TopProduct[] = [
      {
        productId: "p1",
        productName: "Tacos",
        categoryName: "Comida",
        totalQuantity: 42,
        totalRevenue: 84_000,
      },
    ];
    const result = transformTopProductsData(input);
    expect(result[0]).toEqual({
      name: "Tacos",
      quantity: 42,
      revenue: 84_000,
    });
  });
});

describe("formatSignedQuantity", () => {
  it("strips trailing zeroes and keeps the minus sign", () => {
    expect(formatSignedQuantity("20.000000")).toBe("20");
    expect(formatSignedQuantity("-12.500000")).toBe("−12.5");
  });
});

describe("formatCostStatus", () => {
  it("keeps incomplete historical costs explicit", () => {
    expect(formatCostStatus(null, "incomplete")).toBe("Incompleto");
    expect(formatCostStatus("10.0000000000", "incomplete")).toBe("Incompleto");
  });

  it("formats complete posted costs as currency", () => {
    expect(formatCostStatus("1500", "complete")).toBe(formatCurrency(1500));
  });
});

describe("isInventoryReportTab", () => {
  it("identifies usage and material-margin tabs", () => {
    expect(isInventoryReportTab("uso")).toBe(true);
    expect(isInventoryReportTab("margenes")).toBe(true);
    expect(isInventoryReportTab("productos")).toBe(false);
  });
});

// ── formatChartTooltip ────────────────────────────────────────────────────

describe("formatChartTooltip", () => {
  it("formats the Ingresos series as currency", () => {
    expect(formatChartTooltip(150_000, "Ingresos")).toEqual([
      formatCurrency(150_000),
      "Ingresos",
    ]);
    expect(formatChartTooltip(150_000, "Ingresos")[0]).toMatch(DOLLAR_RE);
  });

  it("formats quantity and order series as plain numbers", () => {
    expect(formatChartTooltip(1234, "Cantidad")).toEqual(["1,234", "Cantidad"]);
    expect(formatChartTooltip(7, "Órdenes")).toEqual(["7", "Órdenes"]);
  });
});
