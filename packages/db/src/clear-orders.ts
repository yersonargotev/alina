import { db } from "./index";
import {
  encargo,
  encargoAgreementLine,
  encargoAgreementRevision,
  encargoDisposition,
  encargoHandoverEvent,
  encargoPayment,
  encargoRefundAuthorization,
  encargoRequirement,
  notification,
  order,
  orderItem,
  orderItemModifier,
  orderItemRecipe,
  production,
  productionInput,
  productionOutput,
  stockMovement,
  stockReservation,
} from "./schema";

// Every table that references an order, directly or through another table in
// this list, ordered so each table is emptied before the tables it references.
const orderDataChildrenFirst = [
  encargoDisposition,
  encargoAgreementLine,
  encargoRequirement,
  encargoHandoverEvent,
  encargoPayment,
  encargoRefundAuthorization,
  encargoAgreementRevision,
  encargo,
  productionInput,
  productionOutput,
  stockMovement,
  production,
  stockReservation,
  orderItemRecipe,
  orderItemModifier,
  orderItem,
  notification,
  order,
] as const;

/**
 * Deletes every order and every row that depends on one. Destructive: for
 * seeds and test setup only, never production data.
 */
export const clearOrders = async (): Promise<void> => {
  await db.transaction(async (tx) => {
    for (const table of orderDataChildrenFirst) {
      await tx.delete(table);
    }
  });
};
