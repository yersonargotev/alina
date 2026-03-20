import { Badge } from "@pan-de-yuca/ui/components/badge";
import { Button } from "@pan-de-yuca/ui/components/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@pan-de-yuca/ui/components/card";
import { Input } from "@pan-de-yuca/ui/components/input";
import { Label } from "@pan-de-yuca/ui/components/label";
import { ResponsiveDialog } from "@pan-de-yuca/ui/components/responsive-dialog";
import { CardGridSkeleton } from "@pan-de-yuca/ui/components/skeletons/card-grid-skeleton";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Pencil, Plus, ToggleLeft, ToggleRight } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { useTRPC } from "@/utils/trpc";

export const Route = createFileRoute("/admin/mesas")({
  component: AdminMesas,
});

interface TableFormData {
  capacity: string;
  label: string;
  number: string;
}

const EMPTY_FORM: TableFormData = {
  number: "",
  label: "",
  capacity: "",
};

function AdminMesas() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<TableFormData>(EMPTY_FORM);

  const tablesQuery = useQuery(trpc.tables.list.queryOptions());
  const tables = tablesQuery.data ?? [];

  const invalidateTables = () => {
    queryClient.invalidateQueries({
      queryKey: trpc.tables.list.queryKey(),
    });
  };

  const createTable = useMutation(
    trpc.tables.create.mutationOptions({
      onSuccess: () => {
        invalidateTables();
        setDialogOpen(false);
        setForm(EMPTY_FORM);
        toast.success("Mesa creada");
      },
      onError: (error) => {
        toast.error(`Error: ${error.message}`);
      },
    })
  );

  const updateTable = useMutation(
    trpc.tables.update.mutationOptions({
      onSuccess: () => {
        invalidateTables();
        setDialogOpen(false);
        setEditingId(null);
        setForm(EMPTY_FORM);
        toast.success("Mesa actualizada");
      },
      onError: (error) => {
        toast.error(`Error: ${error.message}`);
      },
    })
  );

  const handleOpenCreate = () => {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setDialogOpen(true);
  };

  const handleOpenEdit = (table: {
    capacity: number | null;
    id: string;
    label: string | null;
    number: number;
  }) => {
    setEditingId(table.id);
    setForm({
      number: String(table.number),
      label: table.label ?? "",
      capacity: table.capacity ? String(table.capacity) : "",
    });
    setDialogOpen(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();

    if (editingId) {
      updateTable.mutate({
        id: editingId,
        label: form.label || undefined,
        capacity: form.capacity
          ? Number.parseInt(form.capacity, 10)
          : undefined,
      });
    } else {
      const num = Number.parseInt(form.number, 10);

      if (Number.isNaN(num) || num <= 0) {
        toast.error("Ingrese un numero de mesa valido");
        return;
      }

      createTable.mutate({
        number: num,
        label: form.label || undefined,
        capacity: form.capacity
          ? Number.parseInt(form.capacity, 10)
          : undefined,
      });
    }
  };

  const handleToggleActive = (table: { id: string; isActive: boolean }) => {
    updateTable.mutate({
      id: table.id,
      isActive: !table.isActive,
    });
  };

  const isPending = createTable.isPending || updateTable.isPending;

  if (tablesQuery.isLoading) {
    return <CardGridSkeleton cards={6} />;
  }

  const submitButton = (
    <Button
      className="w-full sm:w-auto"
      disabled={isPending}
      form="table-form"
      type="submit"
    >
      {isPending && "Guardando..."}
      {!isPending && editingId && "Guardar cambios"}
      {!(isPending || editingId) && "Crear mesa"}
    </Button>
  );

  return (
    <div className="p-3 md:p-4">
      <div className="mb-3 flex items-center justify-between md:mb-4">
        <h1 className="font-bold text-lg md:text-xl">Mesas</h1>

        <Button onClick={handleOpenCreate} size="sm">
          <Plus aria-hidden="true" className="mr-1 size-4" />
          <span className="hidden sm:inline">Nueva Mesa</span>
          <span className="sm:hidden">Nueva</span>
        </Button>
      </div>

      <ResponsiveDialog
        description={
          editingId
            ? "Modifique los datos de la mesa."
            : "Complete los datos de la nueva mesa."
        }
        footer={submitButton}
        onOpenChange={setDialogOpen}
        open={dialogOpen}
        title={editingId ? "Editar Mesa" : "Nueva Mesa"}
      >
        <form className="grid gap-3" id="table-form" onSubmit={handleSubmit}>
          {editingId ? null : (
            <div className="grid gap-1.5">
              <Label htmlFor="table-number">Numero</Label>
              <Input
                id="table-number"
                min="1"
                onChange={(e) =>
                  setForm((f) => ({ ...f, number: e.target.value }))
                }
                placeholder="1"
                required
                type="number"
                value={form.number}
              />
            </div>
          )}

          <div className="grid gap-1.5">
            <Label htmlFor="table-label">Etiqueta (opcional)</Label>
            <Input
              id="table-label"
              onChange={(e) =>
                setForm((f) => ({ ...f, label: e.target.value }))
              }
              placeholder="Terraza 1, VIP, etc."
              value={form.label}
            />
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="table-capacity">Capacidad (opcional)</Label>
            <Input
              id="table-capacity"
              min="1"
              onChange={(e) =>
                setForm((f) => ({ ...f, capacity: e.target.value }))
              }
              placeholder="4"
              type="number"
              value={form.capacity}
            />
          </div>
        </form>
      </ResponsiveDialog>

      {tables.length === 0 ? (
        <p className="py-8 text-center text-muted-foreground text-sm">
          No hay mesas registradas
        </p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {tables.map((table) => (
            <TableCard
              isToggling={updateTable.isPending}
              key={table.id}
              onEdit={() => handleOpenEdit(table)}
              onToggle={() => handleToggleActive(table)}
              table={table}
            />
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Individual table card extracted to reduce cognitive complexity.
 */
function TableCard({
  table,
  onEdit,
  onToggle,
  isToggling,
}: {
  isToggling: boolean;
  onEdit: () => void;
  onToggle: () => void;
  table: {
    capacity: number | null;
    id: string;
    isActive: boolean;
    label: string | null;
    number: number;
  };
}) {
  const displayLabel = table.label
    ? `Mesa ${table.number} - ${table.label}`
    : `Mesa ${table.number}`;

  return (
    <Card className={table.isActive ? undefined : "opacity-60"}>
      <CardHeader className="pb-2">
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="text-sm">{displayLabel}</CardTitle>
          <Badge variant={table.isActive ? "default" : "destructive"}>
            {table.isActive ? "Activa" : "Inactiva"}
          </Badge>
        </div>
      </CardHeader>
      <CardContent>
        <p className="mb-3 text-muted-foreground text-xs">
          {table.capacity
            ? `Capacidad: ${table.capacity} personas`
            : "Sin capacidad definida"}
        </p>

        <div className="flex gap-2">
          <Button
            className="min-h-11"
            onClick={onEdit}
            size="sm"
            variant="outline"
          >
            <Pencil aria-hidden="true" className="mr-1 size-3" />
            Editar
          </Button>
          <Button
            className="min-h-11"
            disabled={isToggling}
            onClick={onToggle}
            size="sm"
            variant="ghost"
          >
            {table.isActive ? (
              <ToggleRight aria-hidden="true" className="mr-1 size-3" />
            ) : (
              <ToggleLeft aria-hidden="true" className="mr-1 size-3" />
            )}
            {table.isActive ? "Desactivar" : "Activar"}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
