/**
 * Helpers for the /caja/cierre (cash-shift close) page.
 * Money is handled in integer cents; inputs are typed in pesos.
 */

export type DifferenceKind = "exact" | "shortage" | "surplus";

/**
 * Parses a cash amount typed in pesos into integer cents.
 * Accepts "100", "100.50", "100,50" and a leading "$".
 * Returns null when the input is empty, non-numeric, or negative.
 */
export function parseCashToCents(raw: string): number | null {
  const cleaned = raw.trim().replaceAll("$", "").replaceAll(" ", "");
  if (cleaned === "") {
    return null;
  }
  // "1,250.75" → thousands separator; "100,50" → decimal comma.
  const normalized =
    cleaned.includes(".") && cleaned.includes(",")
      ? cleaned.replaceAll(",", "")
      : cleaned.replace(",", ".");
  const value = Number(normalized);
  if (!Number.isFinite(value) || value < 0) {
    return null;
  }
  return Math.round(value * 100);
}

/**
 * Short Spanish label for a counted difference kind.
 */
export function differenceText(kind: DifferenceKind): string {
  if (kind === "surplus") {
    return "Sobrante";
  }
  if (kind === "shortage") {
    return "Faltante";
  }
  return "Exacto";
}

/**
 * Formats a shift timestamp for display (date + HH:MM).
 */
export function formatShiftDateTime(dateValue: Date | string): string {
  const date = typeof dateValue === "string" ? new Date(dateValue) : dateValue;
  const day = date.toLocaleDateString("es", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
  const time = date.toLocaleTimeString("es", {
    hour: "2-digit",
    minute: "2-digit",
  });
  return `${day} ${time}`;
}
