import { Badge } from "@pan-de-yuca/ui/components/badge";
import { Button } from "@pan-de-yuca/ui/components/button";
import { Checkbox } from "@pan-de-yuca/ui/components/checkbox";
import {
  Sheet,
  SheetContent,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@pan-de-yuca/ui/components/sheet";
import { cn } from "@pan-de-yuca/ui/lib/utils";
import { useCallback, useMemo, useState } from "react";

interface ModifierOption {
  id: string;
  isAvailable: boolean;
  name: string;
  priceDelta: number;
}

interface ModifierGroupData {
  id: string;
  maxSelect: number;
  minSelect: number;
  modifiers: ModifierOption[];
  name: string;
}

interface ModifierSelection {
  modifierId: string;
  name: string;
  priceDelta: number;
}

interface ModifierPickerSheetProps {
  groups: ModifierGroupData[];
  onConfirm: (selections: ModifierSelection[]) => void;
  onOpenChange: (open: boolean) => void;
  open: boolean;
  product: { id: string; name: string; price: number };
}

/**
 * Formats a price from cents to display format (e.g., 1550 -> "15.50").
 */
const formatPrice = (cents: number): string => (cents / 100).toFixed(2);

/**
 * Formats a price delta for display (e.g., 150 -> "+$1.50", -100 -> "-$1.00").
 */
const formatDelta = (cents: number): string => {
  if (cents === 0) {
    return "";
  }
  const sign = cents > 0 ? "+" : "-";
  return ` ${sign}$${formatPrice(Math.abs(cents))}`;
};

const getModifierOptionClass = (isSelected: boolean): string =>
  isSelected
    ? "border-primary/50 bg-primary/5"
    : "border-border bg-card hover:border-primary/30";

/**
 * Bottom sheet for selecting modifiers on a product.
 * Enforces min/max selection rules per group.
 * Disables confirm button until all required groups are satisfied.
 */
export function ModifierPickerSheet({
  product,
  groups,
  open,
  onOpenChange,
  onConfirm,
}: ModifierPickerSheetProps) {
  // Track selected modifier IDs per group
  const [selections, setSelections] = useState<Map<string, Set<string>>>(
    new Map()
  );

  // Reset selections when sheet opens
  const handleOpenChange = useCallback(
    (nextOpen: boolean) => {
      if (nextOpen) {
        setSelections(new Map());
      }
      onOpenChange(nextOpen);
    },
    [onOpenChange]
  );

  const toggleModifier = useCallback(
    (groupId: string, modifierId: string, maxSelect: number) => {
      setSelections((prev) => {
        const next = new Map(prev);
        const groupSet = new Set(next.get(groupId) ?? []);

        if (groupSet.has(modifierId)) {
          groupSet.delete(modifierId);
        } else {
          // If max is 1 (radio-like), replace selection
          if (maxSelect === 1) {
            groupSet.clear();
          }
          // Only add if under max
          if (groupSet.size < maxSelect) {
            groupSet.add(modifierId);
          }
        }

        next.set(groupId, groupSet);
        return next;
      });
    },
    []
  );

  // Check if all required groups are satisfied
  const allRequiredSatisfied = useMemo(() => {
    for (const group of groups) {
      if (group.minSelect > 0) {
        const selected = selections.get(group.id);
        if (!selected || selected.size < group.minSelect) {
          return false;
        }
      }
    }
    return true;
  }, [groups, selections]);

  // Compute total price with modifiers
  const totalDelta = useMemo(() => {
    let delta = 0;
    for (const group of groups) {
      const selectedIds = selections.get(group.id);
      if (!selectedIds) {
        continue;
      }
      for (const mod of group.modifiers) {
        if (selectedIds.has(mod.id)) {
          delta += mod.priceDelta;
        }
      }
    }
    return delta;
  }, [groups, selections]);

  const handleConfirm = useCallback(() => {
    const result: ModifierSelection[] = [];
    for (const group of groups) {
      const selectedIds = selections.get(group.id);
      if (!selectedIds) {
        continue;
      }
      for (const mod of group.modifiers) {
        if (selectedIds.has(mod.id)) {
          result.push({
            modifierId: mod.id,
            name: mod.name,
            priceDelta: mod.priceDelta,
          });
        }
      }
    }
    onConfirm(result);
    onOpenChange(false);
  }, [groups, selections, onConfirm, onOpenChange]);

  return (
    <Sheet onOpenChange={handleOpenChange} open={open} side="bottom">
      <SheetContent
        className="flex max-h-[85vh] flex-col overflow-hidden"
        side="bottom"
      >
        <SheetHeader>
          <SheetTitle>{product.name}</SheetTitle>
          <p className="font-semibold text-muted-foreground text-xs">
            ${formatPrice(product.price)}
            {totalDelta !== 0 && (
              <span className="text-foreground">
                {" "}
                &rarr; ${formatPrice(product.price + totalDelta)}
              </span>
            )}
          </p>
        </SheetHeader>

        <div className="flex-1 space-y-4 overflow-y-auto pr-1">
          {groups.map((group) => {
            const selectedIds = selections.get(group.id) ?? new Set<string>();
            const isRequired = group.minSelect > 0;
            const isSatisfied = selectedIds.size >= group.minSelect;

            return (
              <div key={group.id}>
                <div className="mb-2 flex items-center gap-2">
                  <span className="font-medium text-sm">{group.name}</span>
                  {isRequired && !isSatisfied ? (
                    <Badge className="text-[10px]" variant="destructive">
                      Requerido
                    </Badge>
                  ) : null}
                  <span className="text-muted-foreground text-xs">
                    {group.maxSelect === 1
                      ? "Elige 1"
                      : `Elige ${group.minSelect}-${group.maxSelect}`}
                  </span>
                </div>

                <div className="space-y-1">
                  {group.modifiers.map((mod) => {
                    const isSelected = selectedIds.has(mod.id);
                    const isDisabled = !mod.isAvailable;
                    const isMaxReached =
                      !isSelected && selectedIds.size >= group.maxSelect;

                    const stateClass = isDisabled
                      ? "cursor-not-allowed border-muted bg-muted/50 opacity-50"
                      : getModifierOptionClass(isSelected);

                    return (
                      <button
                        aria-label={`${isSelected ? "Quitar" : "Agregar"} ${mod.name}`}
                        className={cn(
                          "flex w-full items-center gap-3 rounded-md border px-3 py-2.5 text-left transition-colors",
                          stateClass,
                          isMaxReached &&
                            !isDisabled &&
                            "cursor-not-allowed opacity-50"
                        )}
                        disabled={isDisabled || isMaxReached}
                        key={mod.id}
                        onClick={() =>
                          toggleModifier(group.id, mod.id, group.maxSelect)
                        }
                        type="button"
                      >
                        <Checkbox
                          aria-hidden="true"
                          checked={isSelected}
                          className="pointer-events-none"
                          tabIndex={-1}
                        />
                        <span className="flex-1 text-sm">{mod.name}</span>
                        {mod.priceDelta !== 0 && (
                          <span className="text-muted-foreground text-xs">
                            {formatDelta(mod.priceDelta)}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>

        <SheetFooter className="pt-2">
          <div className="flex w-full items-center gap-2">
            <Button
              className="min-h-11 flex-1"
              disabled={!allRequiredSatisfied}
              onClick={handleConfirm}
            >
              Confirmar &mdash; ${formatPrice(product.price + totalDelta)}
            </Button>
          </div>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

export type {
  ModifierGroupData,
  ModifierOption,
  ModifierPickerSheetProps,
  ModifierSelection,
};
