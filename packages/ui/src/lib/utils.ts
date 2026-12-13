import { clsx } from "clsx";
import type { ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/**
 * Formats a price from cents to a display string with two decimal places.
 * Example: formatPrice(1500) → "15.00"
 */
export const formatPrice = (cents: number): string => (cents / 100).toFixed(2);

/**
 * Calculates the elapsed time since the given date and returns a human-readable string.
 * Examples: "Ahora", "25 min", "1h 30m"
 */
export const getElapsedTime = (createdAt: Date | string): string => {
  const created =
    typeof createdAt === "string" ? new Date(createdAt) : createdAt;
  const now = new Date();
  const diffMs = now.getTime() - created.getTime();
  const diffMin = Math.floor(diffMs / 60_000);

  if (diffMin < 1) {
    return "Ahora";
  }
  if (diffMin < 60) {
    return `${diffMin} min`;
  }

  const diffHours = Math.floor(diffMin / 60);
  const remainingMin = diffMin % 60;
  return `${diffHours}h ${remainingMin}m`;
};
