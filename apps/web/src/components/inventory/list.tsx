import { formatPrice } from "@alina/ui/lib/utils";
import type * as React from "react";

/**
 * Shared presentation helpers for the inventory list screens (stock,
 * portions, production): search matching, money and the label/value grid
 * their detail dialogs open with.
 */

const DIACRITICS = /\p{Diacritic}/gu;

const normalize = (value: string) =>
  value.normalize("NFD").replaceAll(DIACRITICS, "").toLowerCase().trim();

/** True when the query is empty or any value contains it, ignoring accents */
export function matchesSearch(query: string, ...values: string[]) {
  const needle = normalize(query);
  return (
    needle.length === 0 ||
    values.some((value) => normalize(value).includes(needle))
  );
}

/** A decimal string of USD cents, as the inventory API returns it */
export const centsToMoney = (cents: string) => `$${formatPrice(Number(cents))}`;

export interface Fact {
  label: string;
  value: React.ReactNode;
}

/** Label/value pairs at the top of a detail dialog */
export function FactList({ facts, label }: { facts: Fact[]; label: string }) {
  return (
    <dl
      aria-label={label}
      className="bg-muted/50 rounded-surface grid grid-cols-2 gap-x-4 gap-y-3 p-4 text-sm sm:grid-cols-3"
    >
      {facts.map((fact) => (
        <div className="flex min-w-0 flex-col gap-0.5" key={fact.label}>
          <dt className="text-muted-foreground text-xs">{fact.label}</dt>
          <dd className="font-medium tabular-nums">{fact.value}</dd>
        </div>
      ))}
    </dl>
  );
}
