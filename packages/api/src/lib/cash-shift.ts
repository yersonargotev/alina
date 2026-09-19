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

export interface ShiftEncargoEvent {
  amount: number;
  kind?: "payment" | "refund" | string;
  paymentMethod: string | null;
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

function addMethodAmount(
  method: string | null,
  amount: number,
  buckets: {
    cardSales: number;
    cashSales: number;
    otherSales: number;
    transferSales: number;
  }
) {
  if (method === "efectivo") {
    buckets.cashSales += amount;
    return;
  }
  if (method === "tarjeta") {
    buckets.cardSales += amount;
    return;
  }
  if (method === "transferencia") {
    buckets.transferSales += amount;
    return;
  }
  buckets.otherSales += amount;
}

/**
 * Groups paid table orders and encargo monetary events by payment method
 * and derives the expected cash. Table-order count stays on `orders`.
 */
export function summarizeShiftPayments(
  orders: ShiftPaidOrder[],
  openingCash: number,
  encargoEvents: ShiftEncargoEvent[] = []
): CashShiftSummary {
  const buckets = {
    cashSales: 0,
    cardSales: 0,
    transferSales: 0,
    otherSales: 0,
  };

  for (const paidOrder of orders) {
    addMethodAmount(paidOrder.paymentMethod, orderTotal(paidOrder), buckets);
  }
  for (const event of encargoEvents) {
    const signed = event.kind === "refund" ? -event.amount : event.amount;
    addMethodAmount(event.paymentMethod, signed, buckets);
  }

  return {
    cardSales: buckets.cardSales,
    cashSales: buckets.cashSales,
    expectedCash: openingCash + buckets.cashSales,
    orderCount: orders.length,
    otherSales: buckets.otherSales,
    totalSales:
      buckets.cashSales +
      buckets.cardSales +
      buckets.transferSales +
      buckets.otherSales,
    transferSales: buckets.transferSales,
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
