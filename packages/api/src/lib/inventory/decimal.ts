import { TRPCError } from "@trpc/server";
import { Decimal } from "decimal.js";
import { z } from "zod";

// Quantity is NUMERIC(20,6); valuation is minor currency units NUMERIC(28,10).
// 80 digits preserve intermediate products; only unit-cost division rounds half-up.
export const Exact = Decimal.clone({
  precision: 80,
  rounding: Decimal.ROUND_HALF_UP,
});
const quantityPattern = /^\d{1,14}(?:\.\d{1,6})?$/;
const moneyPattern = /^\d{1,18}(?:\.\d{1,10})?$/;
export function bounded(value: Decimal, scale: number, digits: number): string {
  if (
    !value.isFinite() ||
    value.isNegative() ||
    value.gte(new Exact(10).pow(digits)) ||
    value.decimalPlaces() > scale
  ) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Valor fuera de rango o precisión",
    });
  }
  return value.toFixed(scale);
}
export const quantityString = (value: Decimal) => bounded(value, 6, 14);
export const costString = (value: Decimal) => bounded(value, 10, 18);
// Ledger exits post signed quantities and values; only the absolute range and
// scale are enforced, never the direction of the movement.
function signedBounded(value: Decimal, scale: number, digits: number): string {
  if (
    !value.isFinite() ||
    value.abs().gte(new Exact(10).pow(digits)) ||
    value.decimalPlaces() > scale
  ) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Valor fuera de rango o precisión",
    });
  }
  return value.toFixed(scale);
}
export const signedQuantityString = (value: Decimal) =>
  signedBounded(value, 6, 14);
export const signedCostString = (value: Decimal) =>
  signedBounded(value, 10, 18);
// Inputs arrive in canonical form: SQLite stores decimal TEXT exactly as written,
// so "10" and "10.000000" would otherwise be different stored values.
export const quantityInput = z
  .string()
  .regex(quantityPattern, "Cantidad decimal fuera de rango o precisión")
  .transform((value) => quantityString(new Exact(value)));
export const costInput = z
  .string()
  .regex(moneyPattern, "Costo decimal fuera de rango o precisión")
  .transform((value) => costString(new Exact(value)));
