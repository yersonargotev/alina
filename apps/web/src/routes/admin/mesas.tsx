import type { AppRouter } from "@alina/api/routers/index";
import { Button } from "@alina/ui/components/button";
import {
  DataList,
  DataListToolbar,
  ToneBadge,
} from "@alina/ui/components/data-list";
import type { DataListColumn } from "@alina/ui/components/data-list";
import { Input } from "@alina/ui/components/input";
import { Label } from "@alina/ui/components/label";
import { Page, PageHeader } from "@alina/ui/components/page";
import { ResponsiveDialog } from "@alina/ui/components/responsive-dialog";
import { CardGridSkeleton } from "@alina/ui/components/skeletons/card-grid-skeleton";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import type { inferRouterOutputs } from "@trpc/server";
import { Armchair, Plus, ToggleLeft, ToggleRight } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { useTRPC } from "@/utils/trpc";

export const Route = createFileRoute("/admin/mesas")({
  component: AdminMesas,
});

type Table = inferRouterOutputs<AppRouter>["tables"]["list"][number];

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
    void queryClient.invalidateQueries({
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

  const handleSubmit = (e: React.SubmitEvent) => {
    e.preventDefault();

    if (editingId) {
      updateTable.mutate({
        id: editingId,
        label: form.label || undefined,
        capacity: form.capacity ? Math.trunc(Number(form.capacity)) : undefined,
      });
    } else {
      const num = Math.trunc(Number(form.number));

      if (Number.isNaN(num) || num <= 0) {
        toast.error("Ingrese un numero de mesa valido");
        return;
      }

      createTable.mutate({
        number: num,
        label: form.label || undefined,
        capacity: form.capacity ? Math.trunc(Number(form.capacity)) : undefined,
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
  const editingTable = editingId
    ? tables.find((table) => table.id === editingId)
    : undefined;

  const header = (
    <PageHeader
      actions={
        <Button onClick={handleOpenCreate}>
          <Plus aria-hidden="true" data-icon="inline-start" />
          Nueva mesa
        </Button>
      }
      description="Numeración, capacidad y mesas activas en el salón."
      title="Mesas"
    />
  );

  if (tablesQuery.isLoading) {
    return (
      <Page>
        {header}
        <CardGridSkeleton cards={6} />
      </Page>
    );
  }

  if (tablesQuery.error) {
    return (
      <Page>
        {header}
        <p className="text-destructive p-8 text-center text-sm">
          Error al cargar las mesas.
        </p>
      </Page>
    );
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
    <Page>
      {header}

      <TablesDataList
        onEdit={handleOpenEdit}
        onToggle={handleToggleActive}
        tables={tables}
        togglePending={updateTable.isPending}
      />

      <ResponsiveDialog
        description={
          editingId
            ? "Modifique los datos de la mesa."
            : "Complete los datos de la nueva mesa."
        }
        footer={
          <>
            {editingTable ? (
              // The table toggles in place; on mobile the edit dialog does it
              <Button
                className="w-full sm:mr-auto sm:w-auto"
                disabled={isPending}
                onClick={() => handleToggleActive(editingTable)}
                variant="outline"
              >
                {editingTable.isActive ? (
                  <ToggleRight aria-hidden="true" data-icon="inline-start" />
                ) : (
                  <ToggleLeft aria-hidden="true" data-icon="inline-start" />
                )}
                {editingTable.isActive ? "Desactivar mesa" : "Activar mesa"}
              </Button>
            ) : null}
            {submitButton}
          </>
        }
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
    </Page>
  );
}

type TableFilter = "active" | "all" | "inactive";

const tableName = (table: Table) => `Mesa ${table.number}`;

const capacityLabel = (table: Table) =>
  table.capacity ? `${table.capacity} personas` : "Sin definir";

function TableStatusBadge({ table }: { table: Table }) {
  return (
    <ToneBadge tone={table.isActive ? "success" : "muted"}>
      {table.isActive ? "Activa" : "Inactiva"}
    </ToneBadge>
  );
}

const tableColumnsFor = ({
  onToggle,
  togglePending,
}: {
  onToggle: (table: Table) => void;
  togglePending: boolean;
}): DataListColumn<Table>[] => [
  {
    key: "number",
    header: "Mesa",
    cell: (table) => (
      <span className="font-medium whitespace-nowrap tabular-nums">
        {tableName(table)}
      </span>
    ),
  },
  {
    key: "label",
    header: "Etiqueta",
    cell: (table) => (
      <span className="text-muted-foreground">{table.label ?? "—"}</span>
    ),
  },
  {
    key: "capacity",
    header: "Capacidad",
    hideBelow: "lg",
    cell: (table) => (
      <span className="text-muted-foreground whitespace-nowrap tabular-nums">
        {capacityLabel(table)}
      </span>
    ),
  },
  {
    key: "status",
    header: "Estado",
    cell: (table) => <TableStatusBadge table={table} />,
  },
  {
    key: "toggle",
    header: <span className="sr-only">Activar o desactivar</span>,
    className: "w-px pr-0",
    cell: (table) => (
      <Button
        aria-label={`${table.isActive ? "Desactivar" : "Activar"} ${tableName(table)}`}
        disabled={togglePending}
        onClick={(event) => {
          event.stopPropagation();
          onToggle(table);
        }}
        size="sm"
        variant="ghost"
      >
        {table.isActive ? "Desactivar" : "Activar"}
      </Button>
    ),
  },
];

function TablesDataList({
  onEdit,
  onToggle,
  tables,
  togglePending,
}: {
  onEdit: (table: Table) => void;
  onToggle: (table: Table) => void;
  tables: Table[];
  togglePending: boolean;
}) {
  const [filter, setFilter] = useState<TableFilter>("all");
  const [query, setQuery] = useState("");

  const search = query.trim().toLowerCase();
  const searched = tables.filter(
    (table) =>
      search.length === 0 ||
      tableName(table).toLowerCase().includes(search) ||
      (table.label?.toLowerCase().includes(search) ?? false)
  );
  const active = searched.filter((table) => table.isActive);
  const rows = searched.filter(
    (table) => filter === "all" || table.isActive === (filter === "active")
  );
  const hasFilters = search.length > 0 || filter !== "all";

  return (
    <DataList
      aria-label="Mesas"
      card={(table) => ({
        badge: <TableStatusBadge table={table} />,
        meta: capacityLabel(table),
        subtitle: table.label ?? undefined,
        title: tableName(table),
      })}
      columns={tableColumnsFor({ onToggle, togglePending })}
      empty={
        <div className="text-center">
          <Armchair
            aria-hidden="true"
            className="text-muted-foreground mx-auto mb-3 size-10"
          />
          <p className="text-sm font-medium">
            {hasFilters
              ? "No hay mesas que coincidan con los filtros"
              : "No hay mesas registradas"}
          </p>
          <p className="text-muted-foreground mt-1 text-sm">
            {hasFilters
              ? "Prueba con otro estado, número o etiqueta."
              : "Crea la primera con «Nueva mesa»."}
          </p>
        </div>
      }
      rowAction={{
        cardLabel: "Editar mesa",
        label: "Editar",
        onSelect: onEdit,
      }}
      rowKey={(table) => table.id}
      rows={rows}
      toolbar={
        <DataListToolbar
          filter={filter}
          filters={[
            { value: "all", label: "Todas", count: searched.length },
            {
              value: "active",
              label: "Activas",
              count: active.length,
              tone: "success",
            },
            {
              value: "inactive",
              label: "Inactivas",
              count: searched.length - active.length,
              tone: "muted",
            },
          ]}
          onFilterChange={(value) => setFilter(value as TableFilter)}
          onSearchChange={setQuery}
          search={query}
          searchLabel="Buscar mesa por número o etiqueta"
          searchPlaceholder="Número o etiqueta…"
        />
      }
      total={tables.length}
    />
  );
}
