import type { AppRouter } from "@alina/api/routers/index";
import { Button } from "@alina/ui/components/button";
import {
  DataList,
  DataListToolbar,
  ToneBadge,
} from "@alina/ui/components/data-list";
import type { DataListColumn } from "@alina/ui/components/data-list";
import type { Tone } from "@alina/ui/lib/tone";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { inferRouterOutputs } from "@trpc/server";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { useTRPC } from "@/utils/trpc";
import { useOperationId } from "@/utils/use-operation-id";

import { matchesSearch } from "./list";

type CutoverProduct =
  inferRouterOutputs<AppRouter>["inventory"]["cutoverReview"]["products"][number];
type TrackingFilter = CutoverProduct["tracking"] | "all";

const TRACKING_LABEL = {
  untracked: "Sin seguimiento",
  legacy_tracked: "Contador anterior",
  direct_stock: "Existencias físicas",
  recipe: "Receta",
} as const;

const TRACKING_TONE: Record<CutoverProduct["tracking"], Tone> = {
  untracked: "muted",
  legacy_tracked: "warning",
  direct_stock: "success",
  recipe: "info",
};

const notesOf = (row: CutoverProduct) =>
  [...row.notes, ...row.blockers].join(" ") || "—";

const PRODUCT_COLUMNS: DataListColumn<CutoverProduct>[] = [
  {
    key: "name",
    header: "Producto",
    cell: (row) => <span className="font-medium">{row.name}</span>,
  },
  {
    key: "tracking",
    header: "Seguimiento",
    cell: (row) => (
      <ToneBadge tone={TRACKING_TONE[row.tracking]}>
        {TRACKING_LABEL[row.tracking]}
      </ToneBadge>
    ),
  },
  {
    key: "counter",
    header: "Contador",
    align: "right",
    cell: (row) => (
      <span className="whitespace-nowrap">
        {row.legacyStockCount ?? "nulo"}
      </span>
    ),
  },
  {
    key: "notes",
    header: "Notas",
    hideBelow: "lg",
    className: "max-w-md",
    cell: (row) => (
      <span
        className={
          row.blockers.length > 0 ? "text-destructive" : "text-muted-foreground"
        }
      >
        {notesOf(row)}
      </span>
    ),
  },
];

function CutoverProducts({ products }: { products: CutoverProduct[] }) {
  const [tracking, setTracking] = useState<TrackingFilter>("all");
  const [query, setQuery] = useState("");
  const searched = useMemo(
    () => products.filter((row) => matchesSearch(query, row.name)),
    [products, query]
  );
  const rows = searched.filter(
    (row) => tracking === "all" || row.tracking === tracking
  );
  const trackings = Object.keys(TRACKING_LABEL) as CutoverProduct["tracking"][];
  return (
    <DataList
      aria-label="Revisión de productos para el corte"
      card={(row) => ({
        badge: (
          <ToneBadge tone={TRACKING_TONE[row.tracking]}>
            {TRACKING_LABEL[row.tracking]}
          </ToneBadge>
        ),
        meta: `Contador: ${row.legacyStockCount ?? "nulo"}`,
        subtitle: notesOf(row),
        title: row.name,
      })}
      columns={PRODUCT_COLUMNS}
      empty={
        <p className="text-muted-foreground text-center text-sm">
          No hay productos que coincidan con los filtros.
        </p>
      }
      rowKey={(row) => row.productId}
      rows={rows}
      toolbar={
        <DataListToolbar
          filter={tracking}
          filterLabel="Filtrar por seguimiento"
          filters={[
            { value: "all", label: "Todos", count: searched.length },
            ...trackings
              .map((value) => ({
                value,
                label: TRACKING_LABEL[value],
                count: searched.filter((row) => row.tracking === value).length,
                tone: TRACKING_TONE[value],
              }))
              .filter(
                (option) => option.count > 0 || option.value === tracking
              ),
          ]}
          onFilterChange={(value) => setTracking(value as TrackingFilter)}
          onSearchChange={setQuery}
          search={query}
          searchLabel="Buscar producto del corte"
          searchPlaceholder="Producto…"
        />
      }
      total={products.length}
    />
  );
}

export function CutoverPanel() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const finalizeId = useOperationId();
  const rollbackId = useOperationId();
  const review = useQuery(trpc.inventory.cutoverReview.queryOptions());
  const invalidate = async () => {
    await queryClient.invalidateQueries({ queryKey: trpc.inventory.pathKey() });
    await queryClient.invalidateQueries({ queryKey: trpc.products.pathKey() });
  };
  const finalize = useMutation(
    trpc.inventory.finalizeCutover.mutationOptions({
      onSuccess: async () => {
        finalizeId.reset();
        await invalidate();
        toast.success("Corte de inventario cerrado");
      },
      onError: (error) => {
        toast.error(error.message);
      },
    })
  );
  const rollback = useMutation(
    trpc.inventory.rollbackCutover.mutationOptions({
      onSuccess: async () => {
        rollbackId.reset();
        await invalidate();
        toast.success("Corte revertido antes de movimientos nuevos");
      },
      onError: (error) => {
        toast.error(error.message);
      },
    })
  );
  const { data } = review;
  return (
    <section
      aria-labelledby="inventory-cutover-title"
      className="bg-card ring-border rounded-surface flex flex-col gap-4 p-4 shadow-sm ring-1 md:p-6"
    >
      <div className="flex flex-col gap-1">
        <h2
          className="text-lg font-semibold tracking-tight"
          id="inventory-cutover-title"
        >
          Corte de inventario
        </h2>
        <p className="text-muted-foreground text-sm text-pretty">
          Revisa cada producto, incluida la cantidad cero. El contador de cocina
          no representa insumos. Los pedidos ya descontados se resuelven en el
          flujo autorizado; no se cancelan solos ni se vuelven a descontar.
        </p>
      </div>
      {review.isPending ? (
        <output className="text-muted-foreground block text-sm">
          Revisando catálogo…
        </output>
      ) : null}
      {review.error ? (
        <p className="text-destructive text-sm" role="alert">
          {review.error.message}
        </p>
      ) : null}
      {data ? (
        <>
          <div className="flex flex-wrap gap-2">
            <ToneBadge tone={data.finalized ? "success" : "warning"}>
              {data.finalized ? "Corte cerrado" : "Corte abierto"}
            </ToneBadge>
            <ToneBadge
              tone={data.rollback.beforeWrites ? "muted" : "destructive"}
            >
              {data.rollback.beforeWrites
                ? "Se puede revertir antes de movimientos nuevos"
                : "Hay movimientos: conserva el historial"}
            </ToneBadge>
          </div>
          <p className="text-muted-foreground text-sm">
            Restaurar una copia anterior de la base de datos no es un rollback
            de la aplicación.
          </p>
          {data.blockers.length ? (
            <ul
              aria-label="Pendientes del corte"
              className="text-destructive flex list-disc flex-col gap-2 pl-5 text-sm"
            >
              {data.blockers.map((blocker) => (
                <li key={blocker}>{blocker}</li>
              ))}
            </ul>
          ) : (
            <p className="text-success text-sm">
              El catálogo está listo para cerrar el corte.
            </p>
          )}
          <CutoverProducts products={data.products} />
          <div className="flex flex-wrap gap-2">
            <Button
              disabled={!data.canFinalize || finalize.isPending}
              onClick={() =>
                finalize.mutate({
                  operationId: finalizeId.forPayload({ kind: "finalize" }),
                })
              }
            >
              {finalize.isPending ? "Cerrando…" : "Cerrar corte"}
            </Button>
            <Button
              disabled={!data.canRollbackFinalize || rollback.isPending}
              onClick={() =>
                rollback.mutate({
                  operationId: rollbackId.forPayload({ kind: "rollback" }),
                })
              }
              variant="outline"
            >
              {rollback.isPending
                ? "Revirtiendo…"
                : "Revertir corte sin movimientos nuevos"}
            </Button>
          </div>
        </>
      ) : null}
    </section>
  );
}
