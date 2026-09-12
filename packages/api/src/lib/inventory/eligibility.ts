export function lotEligibility(
  item: { expiryTracked: boolean },
  lot: { expiryDate: string | null },
  asOf: string
): "eligible" | "expired" | "unknown" {
  if (item.expiryTracked && !lot.expiryDate) {
    return "unknown";
  }
  if (lot.expiryDate && lot.expiryDate < asOf) {
    return "expired";
  }
  return "eligible";
}
