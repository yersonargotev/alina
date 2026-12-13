import { Badge } from "@alina/ui/components/badge";
import { Button } from "@alina/ui/components/button";
import { Input } from "@alina/ui/components/input";
import { Separator } from "@alina/ui/components/separator";
import { formatPrice } from "@alina/ui/lib/utils";
import { ChevronDown, ChevronRight, Plus, Trash2 } from "lucide-react";

import { ModifierPriceEditor } from "./modifier-price-editor";

export interface ModifierData {
  id: string;
  isAvailable: boolean;
  name: string;
  priceDelta: number;
  sortOrder: number;
}

export interface ModifierGroupData {
  id: string;
  isActive: boolean;
  maxSelect: number;
  minSelect: number;
  modifiers: ModifierData[];
  name: string;
  sortOrder: number;
}

/**
 * Displays a modifier group with its modifiers, and controls to add/delete.
 */
export function ModifierGroupCard({
  group,
  expanded,
  onToggleExpanded,
  deleteModifierGroup,
  addingModifierToGroup,
  onSetAddingModifierToGroup,
  newModifierName,
  newModifierPrice,
  onSetNewModifierName,
  onSetNewModifierPrice,
  onCreateModifier,
  createModifier,
  deleteModifier,
}: {
  addingModifierToGroup: string | null;
  createModifier: { isPending: boolean };
  deleteModifier: {
    isPending: boolean;
    mutate: (input: { id: string }) => void;
  };
  deleteModifierGroup: {
    isPending: boolean;
    mutate: (input: { id: string }) => void;
  };
  expanded: boolean;
  group: ModifierGroupData;
  newModifierName: string;
  newModifierPrice: string;
  onCreateModifier: (groupId: string) => void;
  onSetAddingModifierToGroup: (groupId: string | null) => void;
  onSetNewModifierName: (name: string) => void;
  onSetNewModifierPrice: (price: string) => void;
  onToggleExpanded: () => void;
}) {
  const constraintLabel =
    group.minSelect > 0
      ? `Requerido (${group.minSelect}-${group.maxSelect})`
      : `Opcional (max ${group.maxSelect})`;

  return (
    <div className="rounded-sm border">
      <button
        className="flex w-full items-center justify-between px-3 py-2 text-left"
        onClick={onToggleExpanded}
        type="button"
      >
        <div className="flex items-center gap-2">
          {expanded ? (
            <ChevronDown aria-hidden="true" className="size-4" />
          ) : (
            <ChevronRight aria-hidden="true" className="size-4" />
          )}
          <span className="text-sm font-medium">{group.name}</span>
          <Badge variant="secondary">{constraintLabel}</Badge>
        </div>
        <div className="flex items-center gap-1">
          <Badge variant="outline">{group.modifiers.length} opcion(es)</Badge>
          <Button
            className="size-8"
            disabled={deleteModifierGroup.isPending}
            onClick={(e) => {
              e.stopPropagation();
              deleteModifierGroup.mutate({ id: group.id });
            }}
            size="sm"
            variant="ghost"
          >
            <Trash2 aria-hidden="true" className="text-destructive size-3" />
          </Button>
        </div>
      </button>

      {expanded ? (
        <div className="border-t px-3 py-2">
          {group.modifiers.length === 0 ? (
            <p className="text-muted-foreground py-2 text-center text-xs">
              Sin opciones
            </p>
          ) : (
            <ul className="space-y-1">
              {group.modifiers.map((mod) => (
                <li
                  className="flex flex-wrap items-center justify-between gap-2 py-1 text-sm"
                  key={mod.id}
                >
                  <div className="flex items-center gap-2">
                    <span>{mod.name}</span>
                    {mod.priceDelta === 0 ? null : (
                      <Badge variant="secondary">
                        +${formatPrice(mod.priceDelta)}
                      </Badge>
                    )}
                    {mod.isAvailable ? null : (
                      <Badge variant="destructive">No disponible</Badge>
                    )}
                  </div>
                  <ModifierPriceEditor modifier={mod} />
                  <Button
                    aria-label={`Eliminar opción ${mod.name}`}
                    className="size-7"
                    disabled={deleteModifier.isPending}
                    onClick={() => deleteModifier.mutate({ id: mod.id })}
                    size="sm"
                    variant="ghost"
                  >
                    <Trash2
                      aria-hidden="true"
                      className="text-destructive size-3"
                    />
                  </Button>
                </li>
              ))}
            </ul>
          )}

          <Separator className="my-2" />

          {addingModifierToGroup === group.id ? (
            <div className="grid gap-2">
              <Input
                onChange={(e) => onSetNewModifierName(e.target.value)}
                placeholder="Nombre (ej: Grande)"
                value={newModifierName}
              />
              <Input
                min="0"
                onChange={(e) => onSetNewModifierPrice(e.target.value)}
                placeholder="Precio extra (USD)"
                step="0.01"
                type="number"
                value={newModifierPrice}
              />
              <div className="flex gap-2">
                <Button
                  disabled={!newModifierName.trim() || createModifier.isPending}
                  onClick={() => onCreateModifier(group.id)}
                  size="sm"
                >
                  Agregar
                </Button>
                <Button
                  onClick={() => {
                    onSetAddingModifierToGroup(null);
                    onSetNewModifierName("");
                    onSetNewModifierPrice("0");
                  }}
                  size="sm"
                  variant="ghost"
                >
                  Cancelar
                </Button>
              </div>
            </div>
          ) : (
            <Button
              onClick={() => {
                onSetAddingModifierToGroup(group.id);
                onSetNewModifierName("");
                onSetNewModifierPrice("0");
              }}
              size="sm"
              variant="outline"
            >
              <Plus aria-hidden="true" className="mr-1 size-3" />
              Agregar opcion
            </Button>
          )}
        </div>
      ) : null}
    </div>
  );
}
