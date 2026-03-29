import { describe, expect, it, mock } from "bun:test";

// Mock db before any imports that trigger @alina/db module evaluation
mock.module("@alina/db", () => ({
  db: {},
}));

mock.module("@alina/db/schema", () => ({
  order: {
    id: "order.id",
    status: "order.status",
    createdAt: "order.createdAt",
    paymentMethod: "order.paymentMethod",
    totalAmount: "order.totalAmount",
  },
  orderItem: {
    id: "orderItem.id",
    orderId: "orderItem.orderId",
    productId: "orderItem.productId",
    quantity: "orderItem.quantity",
    unitPrice: "orderItem.unitPrice",
  },
  product: {
    id: "product.id",
    name: "product.name",
    categoryId: "product.categoryId",
  },
}));

// Dynamic import after mocks are registered
const { comparativeInputSchema, reportFiltersSchema } = await import(
  "./report-queries"
);

// ── reportFiltersSchema ───────────────────────────────────────────────────

describe("reportFiltersSchema", () => {
  it("accepts a valid 7-day range", () => {
    const result = reportFiltersSchema.safeParse({
      dateFrom: "2026-01-01",
      dateTo: "2026-01-07",
    });
    expect(result.success).toBe(true);
  });

  it("accepts a range exactly 90 days", () => {
    const result = reportFiltersSchema.safeParse({
      dateFrom: "2026-01-01",
      dateTo: "2026-04-01",
    });
    expect(result.success).toBe(true);
  });

  it("rejects a range greater than 90 days", () => {
    const result = reportFiltersSchema.safeParse({
      dateFrom: "2026-01-01",
      dateTo: "2026-04-02",
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      const msg = result.error.issues[0]?.message;
      expect(msg).toContain("90 días");
    }
  });

  it("rejects when dateFrom is after dateTo", () => {
    const result = reportFiltersSchema.safeParse({
      dateFrom: "2026-03-01",
      dateTo: "2026-01-01",
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      const msg = result.error.issues[0]?.message;
      expect(msg).toContain("anterior");
    }
  });

  it("accepts optional categoryId as UUID", () => {
    const result = reportFiltersSchema.safeParse({
      dateFrom: "2026-01-01",
      dateTo: "2026-01-07",
      categoryId: "a0000000-0000-1000-a000-000000000001",
    });
    expect(result.success).toBe(true);
  });

  it("rejects invalid categoryId format", () => {
    const result = reportFiltersSchema.safeParse({
      dateFrom: "2026-01-01",
      dateTo: "2026-01-07",
      categoryId: "not-a-uuid",
    });
    expect(result.success).toBe(false);
  });

  it("accepts optional paymentMethod as valid enum", () => {
    for (const method of ["efectivo", "tarjeta", "transferencia"] as const) {
      const result = reportFiltersSchema.safeParse({
        dateFrom: "2026-01-01",
        dateTo: "2026-01-07",
        paymentMethod: method,
      });
      expect(result.success).toBe(true);
    }
  });

  it("rejects invalid paymentMethod", () => {
    const result = reportFiltersSchema.safeParse({
      dateFrom: "2026-01-01",
      dateTo: "2026-01-07",
      paymentMethod: "bitcoin",
    });
    expect(result.success).toBe(false);
  });
});

// ── comparativeInputSchema ────────────────────────────────────────────────

describe("comparativeInputSchema", () => {
  it("accepts two non-overlapping periods", () => {
    const result = comparativeInputSchema.safeParse({
      periodA: { dateFrom: "2026-01-08", dateTo: "2026-01-14" },
      periodB: { dateFrom: "2026-01-01", dateTo: "2026-01-07" },
    });
    expect(result.success).toBe(true);
  });

  it("accepts adjacent periods (boundary — no overlap)", () => {
    const result = comparativeInputSchema.safeParse({
      periodA: { dateFrom: "2026-01-08", dateTo: "2026-01-14" },
      periodB: { dateFrom: "2026-01-15", dateTo: "2026-01-21" },
    });
    expect(result.success).toBe(true);
  });

  it("rejects overlapping periods (A starts inside B)", () => {
    const result = comparativeInputSchema.safeParse({
      periodA: { dateFrom: "2026-01-05", dateTo: "2026-01-14" },
      periodB: { dateFrom: "2026-01-01", dateTo: "2026-01-07" },
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      const msg = result.error.issues[0]?.message;
      expect(msg).toContain("solaparse");
    }
  });

  it("rejects identical periods", () => {
    const result = comparativeInputSchema.safeParse({
      periodA: { dateFrom: "2026-01-01", dateTo: "2026-01-07" },
      periodB: { dateFrom: "2026-01-01", dateTo: "2026-01-07" },
    });
    expect(result.success).toBe(false);
  });

  it("rejects when individual period exceeds 90 days", () => {
    const result = comparativeInputSchema.safeParse({
      periodA: { dateFrom: "2026-01-01", dateTo: "2026-05-01" },
      periodB: { dateFrom: "2025-10-01", dateTo: "2025-10-07" },
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      const msg = result.error.issues[0]?.message;
      expect(msg).toContain("90 días");
    }
  });
});
