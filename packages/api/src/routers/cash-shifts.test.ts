import { beforeEach, describe, expect, it, mock } from "bun:test";

import { TRPCError } from "@trpc/server";

/**
 * Tests for the cash-shift (cierre de caja) router.
 *
 * Mocks @alina/db and @alina/db/schema to avoid a real database.
 * Covers: single-open-shift guard, live summary math, close snapshot,
 * and close-without-open rejection.
 */

// ── Mock state ─────────────────────────────────────────────────────────────

let mockQueryResults: Record<string, unknown> = {};
let mockUpdateValues: unknown[] = [];
let mockInsertValues: unknown[] = [];

const mockDb = {
  batch: (queries: unknown[]) => Promise.all(queries),
  query: {
    cashShift: {
      findFirst: mock(() =>
        Promise.resolve(mockQueryResults.shiftFirst ?? null)
      ),
      findMany: mock(() => Promise.resolve(mockQueryResults.shiftMany ?? [])),
    },
    order: {
      findMany: mock(() => Promise.resolve(mockQueryResults.orderMany ?? [])),
    },
    encargoPayment: {
      findMany: mock(() =>
        Promise.resolve(mockQueryResults.encargoPaymentMany ?? [])
      ),
    },
  },
  insert: mock(() => ({
    values: mock((vals: unknown) => {
      mockInsertValues.push(vals);
      return {
        returning: mock(() =>
          Promise.resolve(mockQueryResults.insertReturning ?? [])
        ),
      };
    }),
  })),
  update: mock(() => ({
    set: mock((vals: unknown) => {
      mockUpdateValues.push(vals);
      return {
        where: mock(() => ({
          returning: mock(() =>
            Promise.resolve(mockQueryResults.updateReturning ?? [])
          ),
        })),
      };
    }),
  })),
};

mock.module("@alina/env/server", () => ({
  env: { BETTER_AUTH_URL: "http://localhost:3001" },
}));

mock.module("@alina/db", () => ({
  db: {
    ...mockDb,
    transaction: async (callback: (tx: typeof mockDb) => Promise<unknown>) =>
      await callback(mockDb),
  },
}));

mock.module("@alina/db/schema", () => ({
  cashShift: {
    id: "cashShift.id",
    status: "cashShift.status",
    openedAt: "cashShift.openedAt",
    closedAt: "cashShift.closedAt",
  },
  order: {
    id: "order.id",
    status: "order.status",
    kind: "order.kind",
    paidAt: "order.paidAt",
    updatedAt: "order.updatedAt",
  },
  encargoPayment: {
    cashShiftId: "encargoPayment.cashShiftId",
  },
}));

// ── Import after mocks ─────────────────────────────────────────────────────

const { cashShiftsRouter } = await import("./cash-shifts");
const { t } = await import("../index");

// ── Helpers ────────────────────────────────────────────────────────────────

const createCaller = (role: string) =>
  t.createCallerFactory(t.router({ cashShifts: cashShiftsRouter }))({
    session: {
      user: { id: "user-1", role },
      session: { id: "sess-1" } as never,
    },
  } as never);

const openShift = {
  id: "shift-1",
  status: "open",
  openedById: "user-1",
  openedAt: new Date("2026-09-04T14:00:00"),
  openingCash: 10_000,
};

beforeEach(() => {
  mockQueryResults = {};
  mockUpdateValues = [];
  mockInsertValues = [];
});

// ── open ───────────────────────────────────────────────────────────────────

describe("cashShifts.open", () => {
  it("abre un turno con el fondo inicial", async () => {
    mockQueryResults.shiftFirst = null;
    mockQueryResults.insertReturning = [{ ...openShift }];

    const caller = createCaller("caja");
    const result = await caller.cashShifts.open({ openingCash: 10_000 });

    expect(result.status).toBe("open");
    expect(mockInsertValues[0]).toMatchObject({
      openingCash: 10_000,
      openedById: "user-1",
      status: "open",
    });
  });

  it("rechaza abrir cuando ya hay un turno abierto", async () => {
    mockQueryResults.shiftFirst = openShift;

    const caller = createCaller("caja");
    const promise = caller.cashShifts.open({ openingCash: 5000 });

    await expect(promise).rejects.toBeInstanceOf(TRPCError);
    expect(mockInsertValues).toHaveLength(0);
  });

  it("rechaza roles sin acceso a caja", async () => {
    const caller = createCaller("mesera");
    await expect(
      caller.cashShifts.open({ openingCash: 0 })
    ).rejects.toBeInstanceOf(TRPCError);
  });
});

// ── getCurrent ─────────────────────────────────────────────────────────────

describe("cashShifts.getCurrent", () => {
  it("devuelve null sin turno abierto", async () => {
    mockQueryResults.shiftFirst = null;

    const caller = createCaller("caja");
    expect(await caller.cashShifts.getCurrent()).toBeNull();
  });

  it("resume el turno con el esperado en vivo", async () => {
    mockQueryResults.shiftFirst = openShift;
    mockQueryResults.orderMany = [
      { paymentMethod: "efectivo", totalAmount: 5000, items: [] },
      { paymentMethod: "tarjeta", totalAmount: 8000, items: [] },
    ];
    mockQueryResults.encargoPaymentMany = [
      { paymentMethod: "efectivo", amount: 2000 },
    ];

    const caller = createCaller("caja");
    const result = await caller.cashShifts.getCurrent();

    expect(result?.shift.id).toBe("shift-1");
    expect(result?.summary.orderCount).toBe(2);
    expect(result?.summary.cashSales).toBe(7000);
    expect(result?.summary.cardSales).toBe(8000);
    // fondo 10_000 + efectivo 7_000
    expect(result?.summary.expectedCash).toBe(17_000);
  });
});

// ── close ──────────────────────────────────────────────────────────────────

describe("cashShifts.close", () => {
  it("cierra con snapshot y calcula sobrante", async () => {
    mockQueryResults.shiftFirst = openShift;
    mockQueryResults.orderMany = [
      { paymentMethod: "efectivo", totalAmount: 5000, items: [] },
      { paymentMethod: "tarjeta", totalAmount: 8000, items: [] },
    ];
    mockQueryResults.updateReturning = [
      { ...openShift, status: "closed", closingCash: 16_000 },
    ];

    const caller = createCaller("caja");
    const result = await caller.cashShifts.close({ closingCash: 16_000 });

    // esperado 15_000, contado 16_000 → sobrante 1_000
    expect(result.difference).toBe(1000);
    expect(result.kind).toBe("surplus");
    expect(mockUpdateValues[0]).toMatchObject({
      status: "closed",
      closingCash: 16_000,
      expectedCash: 15_000,
      cashSales: 5000,
      cardSales: 8000,
      orderCount: 2,
      closedById: "user-1",
    });
  });

  it("detecta faltante", async () => {
    mockQueryResults.shiftFirst = openShift;
    mockQueryResults.orderMany = [
      { paymentMethod: "efectivo", totalAmount: 5000, items: [] },
    ];
    mockQueryResults.updateReturning = [{ ...openShift, status: "closed" }];

    const caller = createCaller("caja");
    const result = await caller.cashShifts.close({ closingCash: 12_000 });

    expect(result.difference).toBe(-3000);
    expect(result.kind).toBe("shortage");
  });

  it("rechaza cerrar sin turno abierto", async () => {
    mockQueryResults.shiftFirst = null;

    const caller = createCaller("caja");
    await expect(
      caller.cashShifts.close({ closingCash: 0 })
    ).rejects.toBeInstanceOf(TRPCError);
    expect(mockUpdateValues).toHaveLength(0);
  });
});

// ── getHistory ─────────────────────────────────────────────────────────────

describe("cashShifts.getHistory", () => {
  it("lista turnos cerrados con su diferencia", async () => {
    mockQueryResults.shiftMany = [
      {
        ...openShift,
        status: "closed",
        expectedCash: 15_000,
        closingCash: 15_000,
      },
    ];

    const caller = createCaller("admin");
    const result = await caller.cashShifts.getHistory({ limit: 20 });

    expect(result).toHaveLength(1);
    expect(result[0]?.difference).toBe(0);
    expect(result[0]?.kind).toBe("exact");
  });
});
