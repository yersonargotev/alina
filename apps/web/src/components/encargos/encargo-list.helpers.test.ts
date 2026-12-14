import { describe, expect, it } from "bun:test";

import {
  countEncargoStages,
  encargoStage,
  encargoStageBadge,
  filterEncargos,
  formatFulfillmentDate,
} from "./encargo-list.helpers";

type Row = Parameters<typeof encargoStage>[0] & {
  customerName: string;
  customerPhone: string;
};

function row(overrides: Partial<Row> & Pick<Row, "customerName">): Row {
  return {
    customerPhone: "3101110000",
    cancellation: { status: "active", at: null, by: null, reason: null },
    handover: {
      status: "pending",
      dispatchedAt: null,
      dispatchedBy: null,
      completedAt: null,
      completedBy: null,
      events: [],
    },
    preparation: { status: "pending", covered: true },
    ...overrides,
  };
}

const ROWS: Row[] = [
  row({ customerName: "Ana Gómez" }),
  row({
    customerName: "Luis Pérez",
    customerPhone: "3209998877",
    preparation: { status: "ready", covered: true },
  }),
  row({
    customerName: "Marta Ruiz",
    preparation: { status: "ready", covered: true },
    handover: {
      status: "completed",
      dispatchedAt: null,
      dispatchedBy: null,
      completedAt: null,
      completedBy: null,
      events: [],
    },
  }),
  row({
    customerName: "Sofía Díaz",
    cancellation: {
      status: "cancelled",
      at: "2026-12-01T12:00:00.000Z",
      by: "user-1",
      reason: "Cliente canceló",
    },
    preparation: { status: "scheduled", covered: false },
  }),
];

describe("encargo list helpers", () => {
  it("collapses cancellation, handover and preparation into one stage", () => {
    expect(ROWS.map((entry) => encargoStage(entry))).toEqual([
      "pending",
      "ready",
      "completed",
      "cancelled",
    ]);
  });

  it("flags a scheduled encargo with shortage as needing attention", () => {
    expect(
      encargoStageBadge(
        row({
          customerName: "Pedro",
          preparation: { status: "scheduled", covered: false },
        })
      )
    ).toEqual({ label: "Programado con faltante", tone: "warning" });
  });

  it("filters by stage and by accent-insensitive name or phone", () => {
    expect(filterEncargos(ROWS, { query: "", stage: "ready" })).toHaveLength(1);
    expect(
      filterEncargos(ROWS, { query: "gomez", stage: "all" }).map(
        (entry) => entry.customerName
      )
    ).toEqual(["Ana Gómez"]);
    expect(
      filterEncargos(ROWS, { query: "320999", stage: "all" }).map(
        (entry) => entry.customerName
      )
    ).toEqual(["Luis Pérez"]);
  });

  it("counts every stage", () => {
    expect(countEncargoStages(ROWS)).toMatchObject({
      pending: 1,
      ready: 1,
      completed: 1,
      cancelled: 1,
      scheduled: 0,
    });
  });

  it("formats the calendar day without shifting time zones", () => {
    expect(formatFulfillmentDate("2026-12-21")).toContain("21");
    expect(formatFulfillmentDate("pronto")).toBe("pronto");
  });
});
