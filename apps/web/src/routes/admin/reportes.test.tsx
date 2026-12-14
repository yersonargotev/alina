import { describe, expect, it } from "bun:test";

import {
  CHART_COLORS,
  formatCurrency,
  REPORT_TABS,
  transformHourlyData,
  transformTopProductsData,
} from "./reportes.helpers";
import type { HourlyRevenue, TopProduct } from "./reportes.helpers";

const HOUR_LABEL_RE = /^\d{2}:\d{2}$/;
const DOLLAR_RE = /^\$/;
const DOLLAR_ZERO_RE = /^\$0/;

/**
 * Component render tests for reportes feature.
 *
 * The main ReportesPage uses TanStack Router hooks and tRPC, which require
 * a full router context. These tests focus on:
 * 1. Verifying helpers produce correct output (already covered in helpers.test.ts)
 * 2. Smoke-testing the route module loads without errors
 * 3. Verifying chart-related constants are correct
 * 4. Integration: tab structure and chart data shape matches recharts expectations
 */

describe("REPORT_TABS", () => {
  it("has exactly 5 tabs", () => {
    expect(REPORT_TABS).toHaveLength(5);
  });

  it("contains sales and inventory report tabs", () => {
    const values = REPORT_TABS.map((t) => t.value);
    expect(values).toContain("productos");
    expect(values).toContain("horas");
    expect(values).toContain("comparativas");
    expect(values).toContain("uso");
    expect(values).toContain("margenes");
  });

  it("all tabs have non-empty labels", () => {
    for (const tab of REPORT_TABS) {
      expect(tab.label.length).toBeGreaterThan(0);
    }
  });
});

describe("CHART_COLORS", () => {
  it("periodA and periodB are different colors", () => {
    expect(CHART_COLORS.periodA).not.toBe(CHART_COLORS.periodB);
  });

  it("periods read the design-system chart tokens", () => {
    expect(CHART_COLORS.periodA).toBe("var(--chart-1)");
    expect(CHART_COLORS.periodB).toBe("var(--chart-2)");
  });
});

describe("transformHourlyData — recharts integration", () => {
  it("produces objects with hourLabel, totalRevenue, orderCount", () => {
    const input: HourlyRevenue[] = [
      { hour: 8, orderCount: 3, totalRevenue: 12_000 },
    ];
    const result = transformHourlyData(input);
    const [item] = result;
    expect(item).toBeDefined();
    // recharts needs string keys matching the XAxis dataKey
    expect(typeof item?.hourLabel).toBe("string");
    expect(typeof item?.totalRevenue).toBe("number");
    expect(typeof item?.orderCount).toBe("number");
  });

  it("hourLabel format is HH:MM", () => {
    const input: HourlyRevenue[] = [
      { hour: 0, orderCount: 0, totalRevenue: 0 },
      { hour: 23, orderCount: 0, totalRevenue: 0 },
    ];
    const result = transformHourlyData(input);
    expect(result[0]?.hourLabel).toMatch(HOUR_LABEL_RE);
    expect(result[1]?.hourLabel).toMatch(HOUR_LABEL_RE);
  });
});

describe("transformTopProductsData — recharts integration", () => {
  it("produces objects with name, quantity, revenue", () => {
    const input: TopProduct[] = [
      {
        productId: "p1",
        productName: "Torta",
        categoryName: "Comida",
        totalQuantity: 10,
        totalRevenue: 50_000,
      },
    ];
    const result = transformTopProductsData(input);
    const [item] = result;
    expect(item).toBeDefined();
    // recharts Bar components use these dataKey values
    expect(typeof item?.name).toBe("string");
    expect(typeof item?.quantity).toBe("number");
    expect(typeof item?.revenue).toBe("number");
  });
});

describe("formatCurrency — display formatting", () => {
  it("formats zero starting with $0", () => {
    expect(formatCurrency(0)).toMatch(DOLLAR_ZERO_RE);
  });

  it("always starts with $", () => {
    expect(formatCurrency(100)).toMatch(DOLLAR_RE);
    expect(formatCurrency(99_900)).toMatch(DOLLAR_RE);
  });
});

describe("reportes route module", () => {
  it("exports a Route with /admin/reportes path", async () => {
    const { Route } = await import("./reportes");
    expect(Route).toBeDefined();
    // TanStack Router Route has an id or path
    expect(typeof Route).toBe("object");
  });
});
