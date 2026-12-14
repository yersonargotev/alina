import { relations } from "drizzle-orm";
import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

import { user } from "./auth";
import { enumCheck, nowMs, timestamp } from "./columns";
import { cashShiftStatuses } from "./enums";

/**
 * Cash register shift (turno de caja / arqueo).
 *
 * A shift opens with a starting float (openingCash / fondo inicial) and
 * closes with a counted amount (closingCash / conteo). The backend snapshots
 * the payment breakdown at close time so history stays immutable even as
 * new payments keep flowing.
 *
 * All money columns are integer cents.
 */
export const cashShift = sqliteTable(
  "cash_shift",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    status: text("status", { enum: cashShiftStatuses })
      .default("open")
      .notNull(),
    openedById: text("opened_by_id")
      .notNull()
      .references(() => user.id),
    closedById: text("closed_by_id").references(() => user.id),
    openedAt: timestamp("opened_at").default(nowMs).notNull(),
    closedAt: timestamp("closed_at"),
    openingCash: integer("opening_cash").default(0).notNull(),
    expectedCash: integer("expected_cash"),
    closingCash: integer("closing_cash"),
    cashSales: integer("cash_sales").default(0).notNull(),
    cardSales: integer("card_sales").default(0).notNull(),
    transferSales: integer("transfer_sales").default(0).notNull(),
    otherSales: integer("other_sales").default(0).notNull(),
    orderCount: integer("order_count").default(0).notNull(),
    notes: text("notes"),
  },
  (table) => [
    index("cashShift_status_idx").on(table.status),
    index("cashShift_openedAt_idx").on(table.openedAt),
    enumCheck("cash_shift_status_check", table.status, cashShiftStatuses),
  ]
);

export const cashShiftRelations = relations(cashShift, ({ one }) => ({
  openedBy: one(user, {
    fields: [cashShift.openedById],
    references: [user.id],
    relationName: "cashShiftOpenedBy",
  }),
  closedBy: one(user, {
    fields: [cashShift.closedById],
    references: [user.id],
    relationName: "cashShiftClosedBy",
  }),
}));
