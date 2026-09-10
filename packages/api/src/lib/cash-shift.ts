/**
 * Pure helpers for the cash-shift close (arqueo de caja).
 *
 * All money values are integer cents. The expected cash in drawer is:
 * opening cash (fondo inicial) + cash sales collected during the shift.
 * Card and transfer sales are reported separately — they never sit in
 * the drawer, so they don't affect the expected count.
 */

export interface ShiftPaymentItem {
  quantity: number;
  unitPrice: number;
}

export interface ShiftPaidOrder {
  items: ShiftPaymentItem[];
  paymentMethod: string | null;
  totalAmount: number | null;
}

export interface CashShiftSummary {
  cardSales: number;
  cashSales: number;
  expectedCash: number;
  orderCount: number;
  otherSales: number;
  totalSales: number;
  transferSales: number;
}

export type DifferenceKind = "exact" | "shortage" | "surplus";

/**
 * Order total in cents, preferring the snapshot taken at payment time.
 */
export function orderTotal(order: ShiftPaidOrder): number {
  if (order.totalAmount !== null) {
    return order.totalAmount;
  }
  return order.items.reduce(
    (sum, item) => sum + item.unitPrice * item.quantity,
    0
  );
}

/**
 * Groups paid orders by payment method and derives the expected cash.
 */
export function summarizeShiftPayments(
  orders: ShiftPaidOrder[],
  openingCash: number
): CashShiftSummary {
  let cashSales = 0;
  let cardSales = 0;
  let transferSales = 0;
  let otherSales = 0;

  for (const paidOrder of orders) {
    const total = orderTotal(paidOrder);
    if (paidOrder.paymentMethod === "efectivo") {
      cashSales += total;
    } else if (paidOrder.paymentMethod === "tarjeta") {
      cardSales += total;
    } else if (paidOrder.paymentMethod === "transferencia") {
      transferSales += total;
    } else {
      otherSales += total;
    }
  }

  return {
    cardSales,
    cashSales,
    expectedCash: openingCash + cashSales,
    orderCount: orders.length,
    otherSales,
    totalSales: cashSales + cardSales + transferSales + otherSales,
    transferSales,
  };
}

/**
 * Compares the counted cash against the expected amount.
 * Positive difference = surplus (sobrante), negative = shortage (faltante).
 */
export function describeDifference(
  closingCash: number,
  expectedCash: number
): { difference: number; kind: DifferenceKind } {
  const difference = closingCash - expectedCash;
  if (difference === 0) {
    return { difference, kind: "exact" };
  }
  return { difference, kind: difference > 0 ? "surplus" : "shortage" };
}
