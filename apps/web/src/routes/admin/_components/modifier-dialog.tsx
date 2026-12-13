import { Button } from "@alina/ui/components/button";
import { Input } from "@alina/ui/components/input";
import { Label } from "@alina/ui/components/label";
import { ResponsiveDialog } from "@alina/ui/components/responsive-dialog";
import { Separator } from "@alina/ui/components/separator";
import { Plus } from "lucide-react";

import { ModifierGroupCard } from "./modifier-group-card";
import type { ModifierGroupData } from "./modifier-group-card";

interface ModifierDialogProps {
  addingModifierToGroup: string | null;
  createModifier: { isPending: boolean };
  createModifierGroup: { isPending: boolean };
  deleteModifier: {
    isPending: boolean;
    mutate: (input: { id: string }) => void;
  };
  deleteModifierGroup: {
    isPending: boolean;
    mutate: (input: { id: string }) => void;
  };
  expandedGroups: Set<string>;
  modifierGroups: ModifierGroupData[];
  modifierProductName: string;
  newGroupMaxSelect: string;
  newGroupMinSelect: string;
  newGroupName: string;
  newModifierName: string;
  newModifierPrice: string;
  onCreateGroup: () => void;
  onCreateModifier: (groupId: string) => void;
  onOpenChange: (open: boolean) => void;
  onSetAddingModifierToGroup: (groupId: string | null) => void;
  onSetNewGroupMaxSelect: (value: string) => void;
  onSetNewGroupMinSelect: (value: string) => void;
  onSetNewGroupName: (value: string) => void;
  onSetNewModifierName: (name: string) => void;
  onSetNewModifierPrice: (price: string) => void;
  onToggleGroupExpanded: (groupId: string) => void;
  open: boolean;
}

/**
 * Modifier management dialog — shows modifier groups and controls to add/delete.
 */
export function ModifierDialog({
  open,
  onOpenChange,
  modifierProductName,
  modifierGroups,
  expandedGroups,
  onToggleGroupExpanded,
  addingModifierToGroup,
  onSetAddingModifierToGroup,
  newModifierName,
  newModifierPrice,
  onSetNewModifierName,
  onSetNewModifierPrice,
  onCreateModifier,
  createModifier,
  deleteModifier,
  deleteModifierGroup,
  newGroupName,
  newGroupMinSelect,
  newGroupMaxSelect,
  onSetNewGroupName,
  onSetNewGroupMinSelect,
  onSetNewGroupMaxSelect,
  onCreateGroup,
  createModifierGroup,
}: ModifierDialogProps) {
  return (
    <ResponsiveDialog
      description="Administre los grupos de modificadores y sus opciones."
      onOpenChange={onOpenChange}
      open={open}
      title={`Modificadores — ${modifierProductName}`}
    >
      <div className="grid gap-3">
        {/* Existing modifier groups */}
        {modifierGroups.length === 0 ? (
          <p className="text-muted-foreground py-4 text-center text-sm">
            No hay grupos de modificadores
          </p>
        ) : (
          modifierGroups.map((group) => (
            <ModifierGroupCard
              addingModifierToGroup={addingModifierToGroup}
              createModifier={createModifier}
              deleteModifier={deleteModifier}
              deleteModifierGroup={deleteModifierGroup}
              expanded={expandedGroups.has(group.id)}
              group={group}
              key={group.id}
              newModifierName={newModifierName}
              newModifierPrice={newModifierPrice}
              onCreateModifier={onCreateModifier}
              onSetAddingModifierToGroup={onSetAddingModifierToGroup}
              onSetNewModifierName={onSetNewModifierName}
              onSetNewModifierPrice={onSetNewModifierPrice}
              onToggleExpanded={() => onToggleGroupExpanded(group.id)}
            />
          ))
        )}

        {/* Add new group form */}
        <Separator />
        <p className="text-sm font-medium">Agregar grupo</p>
        <div className="grid gap-2">
          <Input
            onChange={(e) => onSetNewGroupName(e.target.value)}
            placeholder="Nombre del grupo (ej: Tamano)"
            value={newGroupName}
          />
          <div className="grid grid-cols-2 gap-2">
            <div className="grid gap-1">
              <Label className="text-xs" htmlFor="new-group-min">
                Min. seleccion
              </Label>
              <Input
                id="new-group-min"
                min="0"
                onChange={(e) => onSetNewGroupMinSelect(e.target.value)}
                type="number"
                value={newGroupMinSelect}
              />
            </div>
            <div className="grid gap-1">
              <Label className="text-xs" htmlFor="new-group-max">
                Max. seleccion
              </Label>
              <Input
                id="new-group-max"
                min="1"
                onChange={(e) => onSetNewGroupMaxSelect(e.target.value)}
                type="number"
                value={newGroupMaxSelect}
              />
            </div>
          </div>
          <Button
            disabled={!newGroupName.trim() || createModifierGroup.isPending}
            onClick={onCreateGroup}
            size="sm"
          >
            <Plus aria-hidden="true" className="mr-1 size-3" />
            Agregar grupo
          </Button>
        </div>
      </div>
    </ResponsiveDialog>
  );
}
