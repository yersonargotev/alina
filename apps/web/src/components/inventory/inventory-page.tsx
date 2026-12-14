import type { AppRouter } from "@alina/api/routers/index";
import { Button } from "@alina/ui/components/button";
import {
  DataList,
  DataListToolbar,
  ToneBadge,
} from "@alina/ui/components/data-list";
import type {
  DataListColumn,
  DataListFilterOption,
} from "@alina/ui/components/data-list";
import { Page, PageHeader } from "@alina/ui/components/page";
import { ResponsiveDialog } from "@alina/ui/components/responsive-dialog";
import { CardGridSkeleton } from "@alina/ui/components/skeletons/card-grid-skeleton";
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import type { inferRouterOutputs } from "@trpc/server";
import { Package } from "lucide-react";
import type * as React from "react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { useTRPC } from "@/utils/trpc";

import { CorrectionForm } from "./correction-form";
import { CutoverPanel } from "./cutover-panel";
import { ItemForm } from "./item-form";
import { centsToMoney, FactList, matchesSearch } from "./list";
import { ReceiptForm } from "./receipt-form";
import { RemovalForm } from "./removal-form";
import { displayQuantity, StockDetailView } from "./stock-detail";

type StockItem = inferRouterOutputs<AppRouter>["inventory"]["list"][number];
type InventoryFilter = "active" | "low" | "expiring" | "archived";
type Editor =
  | { kind: "create" }
  | {
      kind: "edit" | "receive" | "remove" | "detail" | "archive" | "correct";
      item: StockItem;
    }
  | null;

function editorTitle(editor: Editor): string {
  let title = "Detalle de inventario";
  if (editor?.kind === "detail") {
    title = editor.item.name;
  }
  if (editor?.kind === "create") {
    title = "Nuevo artículo";
  }
  if (editor?.kind === "edit") {
    title = `Editar ${editor.item.name}`;
  }
  if (editor?.kind === "receive") {
    title = `Recibir ${editor.item.name}`;
  }
  if (editor?.kind === "remove") {
    title = `Retirar ${editor.item.name}`;
  }
  if (editor?.kind === "archive") {
    title = `Archivar ${editor.item.name}`;
  }
  if (editor?.kind === "correct") {
    title = `Corregir ${editor.item.name}`;
  }
  return title;
}

const quantity = (value: string, unit: string) =>
  `${displayQuantity(value)} ${unit}`;

const hasUpcomingExpiry = (item: StockItem) =>
  item.lots.some((lot) => lot.upcomingExpiry);

function matchesFilter(item: StockItem, filter: InventoryFilter) {
  if (filter === "archived") {
    return item.archived;
  }
  if (item.archived) {
    return false;
  }
  if (filter === "low") {
    return item.lowStock;
  }
  if (filter === "expiring") {
    return hasUpcomingExpiry(item);
  }
  return true;
}

function valuationLabel(item: StockItem) {
  if (!item.valuation) {
    return "—";
  }
  return item.valuation.status === "incomplete"
    ? "Valoración incompleta"
    : centsToMoney(item.valuation.stockValue ?? "0");
}

function StockBadges({ item }: { item: StockItem }) {
  const upcoming = hasUpcomingExpiry(item);
  if (!(item.archived || item.lowStock || upcoming)) {
    return <span className="text-muted-foreground">—</span>;
  }
  return (
    <span className="flex flex-wrap justify-end gap-1.5 md:justify-start">
      {item.archived ? <ToneBadge tone="muted">Archivado</ToneBadge> : null}
      {item.lowStock ? <ToneBadge tone="warning">Bajo mínimo</ToneBadge> : null}
      {upcoming ? <ToneBadge tone="warning">Próximo a vencer</ToneBadge> : null}
    </span>
  );
}

function UnavailableSummary({ item }: { item: StockItem }) {
  const expired = Number(item.expiredQuantity) > 0;
  const unknown = Number(item.unknownEligibilityQuantity) > 0;
  if (!(expired || unknown)) {
    return <span className="text-muted-foreground">—</span>;
  }
  return (
    <span className="flex flex-col text-xs whitespace-nowrap tabular-nums">
      {expired ? (
        <span className="text-destructive">
          Vencido {quantity(item.expiredQuantity, item.canonicalUnit)}
        </span>
      ) : null}
      {unknown ? (
        <span className="text-muted-foreground">
          Elegibilidad desconocida{" "}
          {quantity(item.unknownEligibilityQuantity, item.canonicalUnit)}
        </span>
      ) : null}
    </span>
  );
}

function Quantity({
  emphasis = false,
  unit,
  value,
}: {
  emphasis?: boolean;
  unit: string;
  value: string;
}) {
  return (
    <span
      className={
        emphasis
          ? "font-medium whitespace-nowrap"
          : "text-muted-foreground whitespace-nowrap"
      }
    >
      {quantity(value, unit)}
    </span>
  );
}

const columnsFor = (isAdmin: boolean): DataListColumn<StockItem>[] => [
  {
    key: "name",
    header: "Artículo",
    cell: (item) => (
      <span className="flex flex-col">
        <span className="font-medium">{item.name}</span>
        <span className="text-muted-foreground text-xs whitespace-nowrap">
          Unidad {item.canonicalUnit} · incremento{" "}
          {displayQuantity(item.increment)}
        </span>
      </span>
    ),
  },
  {
    key: "available",
    header: "Disponible",
    align: "right",
    cell: (item) => (
      <Quantity
        emphasis
        unit={item.canonicalUnit}
        value={item.availableQuantity}
      />
    ),
  },
  {
    key: "physical",
    header: "Físico",
    align: "right",
    cell: (item) => (
      <Quantity unit={item.canonicalUnit} value={item.physicalQuantity} />
    ),
  },
  {
    key: "reserved",
    header: "Reservado",
    align: "right",
    hideBelow: "lg",
    cell: (item) => (
      <Quantity unit={item.canonicalUnit} value={item.reservedQuantity} />
    ),
  },
  {
    key: "minimum",
    header: "Mínimo",
    align: "right",
    hideBelow: "lg",
    cell: (item) => (
      <Quantity unit={item.canonicalUnit} value={item.lowStockThreshold} />
    ),
  },
  {
    key: "unavailable",
    header: "No disponible",
    hideBelow: "xl",
    cell: (item) => <UnavailableSummary item={item} />,
  },
  ...(isAdmin
    ? [
        {
          key: "value",
          header: "Valor",
          align: "right",
          hideBelow: "xl",
          cell: (item) => (
            <span className="whitespace-nowrap">{valuationLabel(item)}</span>
          ),
        } satisfies DataListColumn<StockItem>,
      ]
    : []),
  {
    key: "status",
    header: "Estado",
    cell: (item) => <StockBadges item={item} />,
  },
];

function StockSummary({
  item,
  isAdmin,
}: {
  item: StockItem;
  isAdmin: boolean;
}) {
  const unit = item.canonicalUnit;
  const valuation = isAdmin ? item.valuation : undefined;
  return (
    <FactList
      facts={[
        { label: "Disponible", value: quantity(item.availableQuantity, unit) },
        { label: "Físico", value: quantity(item.physicalQuantity, unit) },
        { label: "Reservado", value: quantity(item.reservedQuantity, unit) },
        { label: "Vencido", value: quantity(item.expiredQuantity, unit) },
        {
          label: "Elegibilidad desconocida",
          value: quantity(item.unknownEligibilityQuantity, unit),
        },
        { label: "Mínimo", value: quantity(item.lowStockThreshold, unit) },
        { label: "Incremento", value: quantity(item.increment, unit) },
        {
          label: "Alerta de vencimiento",
          value: `${item.expiryAlertDays} días`,
        },
        ...(valuation
          ? [
              { label: "Valor", value: valuationLabel(item) },
              ...(valuation.status === "incomplete"
                ? []
                : [
                    {
                      label: "Costo promedio",
                      value: `${displayQuantity(valuation.averageCost ?? "0")} centavos USD / ${unit}`,
                    },
                  ]),
            ]
          : []),
      ]}
      label="Existencias"
    />
  );
}

function StockActions({
  item,
  isAdmin,
  canRecordRemoval,
  onOpen,
}: {
  item: StockItem;
  isAdmin: boolean;
  canRecordRemoval: boolean;
  onOpen: (editor: Editor) => void;
}) {
  if (item.archived || !(isAdmin || canRecordRemoval)) {
    return null;
  }
  return (
    <div className="flex flex-wrap gap-2">
      {isAdmin ? (
        <Button onClick={() => onOpen({ kind: "receive", item })}>
          Recibir
        </Button>
      ) : null}
      {canRecordRemoval ? (
        <Button
          onClick={() => onOpen({ kind: "remove", item })}
          variant={isAdmin ? "outline" : "default"}
        >
          Retirar
        </Button>
      ) : null}
      {isAdmin ? (
        <>
          <Button
            onClick={() => onOpen({ kind: "correct", item })}
            variant="outline"
          >
            Corregir inventario
          </Button>
          <Button
            onClick={() => onOpen({ kind: "edit", item })}
            variant="outline"
          >
            Editar
          </Button>
          <Button
            onClick={() => onOpen({ kind: "archive", item })}
            variant="outline"
          >
            Archivar
          </Button>
        </>
      ) : null}
    </div>
  );
}

function useInventoryMutations(
  onSuccess: () => Promise<void>,
  onError: (failure: { message: string }) => void
) {
  const trpc = useTRPC();
  const create = useMutation(
    trpc.inventory.create.mutationOptions({ onSuccess, onError })
  );
  const update = useMutation(
    trpc.inventory.update.mutationOptions({ onSuccess, onError })
  );
  const receive = useMutation(
    trpc.inventory.receive.mutationOptions({ onSuccess, onError })
  );
  const archive = useMutation(
    trpc.inventory.archive.mutationOptions({ onSuccess, onError })
  );
  const remove = useMutation(
    trpc.inventory.remove.mutationOptions({ onSuccess, onError })
  );
  const correctRemoval = useMutation(
    trpc.inventory.correctRemoval.mutationOptions({ onSuccess, onError })
  );
  const correctStock = useMutation(
    trpc.inventory.correctStock.mutationOptions({ onSuccess, onError })
  );
  const pending =
    create.isPending ||
    update.isPending ||
    receive.isPending ||
    archive.isPending ||
    remove.isPending ||
    correctRemoval.isPending ||
    correctStock.isPending;
  return {
    create,
    update,
    receive,
    archive,
    remove,
    correctRemoval,
    correctStock,
    pending,
  };
}

type InventoryMutations = ReturnType<typeof useInventoryMutations>;
interface InventoryDetailQuery {
  data?: inferRouterOutputs<AppRouter>["inventory"]["detail"];
  error: { message: string } | null;
  isPending: boolean;
}

function InventoryDetailPanel({
  detail,
  isAdmin,
  mutations,
}: {
  detail: InventoryDetailQuery;
  isAdmin: boolean;
  mutations: InventoryMutations;
}) {
  return (
    <>
      {detail.isPending ? <p>Cargando detalle…</p> : null}
      {detail.error ? <p role="alert">{detail.error.message}</p> : null}
      {detail.data ? (
        <StockDetailView
          correctionPending={mutations.correctRemoval.isPending}
          isAdmin={isAdmin}
          item={detail.data}
          onCorrectRemoval={
            isAdmin
              ? (removalId) =>
                  mutations.correctRemoval.mutate({
                    operationId: crypto.randomUUID(),
                    removalId,
                  })
              : undefined
          }
        />
      ) : null}
    </>
  );
}

function InventoryEditorBody({
  canRecordRemoval,
  detail,
  editor,
  isAdmin,
  liveItem,
  mutations,
  onClose,
  onOpen,
}: {
  canRecordRemoval: boolean;
  detail: InventoryDetailQuery;
  editor: Editor;
  isAdmin: boolean;
  /** The detail item as the list last refreshed it */
  liveItem: StockItem | undefined;
  mutations: InventoryMutations;
  onClose: () => void;
  onOpen: (editor: Editor) => void;
}) {
  const { pending } = mutations;
  return (
    <>
      {editor?.kind === "create" ? (
        <ItemForm
          onCancel={() => onClose()}
          onSubmit={(input) => mutations.create.mutate(input)}
          pending={pending}
        />
      ) : null}
      {editor?.kind === "edit" ? (
        <ItemForm
          initial={editor.item}
          onCancel={() => onClose()}
          onSubmit={(input) =>
            mutations.update.mutate({ ...input, id: editor.item.id })
          }
          pending={pending}
        />
      ) : null}
      {editor?.kind === "receive" ? (
        <ReceiptForm
          item={editor.item}
          onCancel={() => onClose()}
          onSubmit={(input) => mutations.receive.mutate(input)}
          pending={pending}
        />
      ) : null}
      {editor?.kind === "remove" ? (
        <RemovalForm
          item={editor.item}
          onCancel={() => onClose()}
          onSubmit={(input) => mutations.remove.mutate(input)}
          pending={pending}
        />
      ) : null}
      {editor?.kind === "correct" ? (
        <CorrectionForm
          itemId={editor.item.id}
          onCancel={() => onClose()}
          onSubmit={(input) => mutations.correctStock.mutate(input)}
          pending={pending}
        />
      ) : null}
      {editor?.kind === "detail" ? (
        <div className="flex flex-col gap-5">
          <StockSummary isAdmin={isAdmin} item={liveItem ?? editor.item} />
          <StockActions
            canRecordRemoval={canRecordRemoval}
            isAdmin={isAdmin}
            item={liveItem ?? editor.item}
            onOpen={onOpen}
          />
          <InventoryDetailPanel
            detail={detail}
            isAdmin={isAdmin}
            mutations={mutations}
          />
        </div>
      ) : null}
      {editor?.kind === "archive" ? (
        <div className="flex flex-col gap-4">
          <p>
            Se conservarán las cantidades, los lotes y el historial. El artículo
            dejará de aceptar recepciones.
          </p>
          <Button
            disabled={pending}
            onClick={() => mutations.archive.mutate({ id: editor.item.id })}
          >
            Confirmar archivo
          </Button>
          <Button
            disabled={pending}
            onClick={() => onClose()}
            variant="outline"
          >
            Cancelar
          </Button>
        </div>
      ) : null}
    </>
  );
}

export function InventoryPage({
  focusedItemId,
  userRole,
}: {
  focusedItemId?: string;
  userRole: "admin" | "mesera" | "cocina" | "caja";
}) {
  const isAdmin = userRole === "admin";
  const canRecordRemoval = ["admin", "cocina", "caja"].includes(userRole);
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const [includeArchived, setIncludeArchived] = useState(
    Boolean(focusedItemId)
  );
  const [editor, setEditor] = useState<Editor>(null);
  const [openedFocus, setOpenedFocus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const items = useQuery(
    trpc.inventory.list.queryOptions(
      { includeArchived },
      // Keeps the list and its toolbar up while archived items load
      { placeholderData: keepPreviousData, refetchInterval: 5000 }
    )
  );
  useEffect(() => {
    if (!(focusedItemId && items.data) || openedFocus === focusedItemId) {
      return;
    }
    const item = items.data.find((row) => row.id === focusedItemId);
    if (item) {
      // oxlint-disable-next-line react/set-state-in-effect -- opens the deep-linked item once its list data arrives
      setEditor({ kind: "detail", item });
      setOpenedFocus(focusedItemId);
    }
  }, [focusedItemId, items.data, openedFocus]);
  const detailId = editor?.kind === "detail" ? editor.item.id : "";
  const detail = useQuery(
    trpc.inventory.detail.queryOptions(
      { id: detailId },
      { enabled: Boolean(detailId), refetchInterval: 5000 }
    )
  );
  const finish = async () => {
    await queryClient.invalidateQueries({ queryKey: trpc.inventory.pathKey() });
    setEditor(null);
    setError(null);
    toast.success("Inventario actualizado");
  };
  const mutations = useInventoryMutations(finish, (failure) =>
    setError(failure.message)
  );
  const { pending } = mutations;
  const open = (next: Editor) => {
    setError(null);
    setEditor(next);
  };
  const [filter, setFilter] = useState<InventoryFilter>("active");
  const [query, setQuery] = useState("");
  const columns = useMemo(() => columnsFor(isAdmin), [isAdmin]);
  const searched = useMemo(
    () => (items.data ?? []).filter((item) => matchesSearch(query, item.name)),
    [items.data, query]
  );
  const rows = searched.filter((item) => matchesFilter(item, filter));
  const countOf = (value: InventoryFilter) =>
    searched.filter((item) => matchesFilter(item, value)).length;
  const filters: DataListFilterOption[] = [
    { value: "active", label: "Activos", count: countOf("active") },
    {
      value: "low",
      label: "Bajo mínimo",
      count: countOf("low"),
      tone: "warning",
    },
    {
      value: "expiring",
      label: "Por vencer",
      count: countOf("expiring"),
      tone: "warning",
    },
    {
      value: "archived",
      label: "Archivados",
      // Archived items load only once asked for, so their count waits too
      count: includeArchived ? countOf("archived") : undefined,
      tone: "muted",
    },
  ];
  const liveItem =
    editor && editor.kind !== "create"
      ? items.data?.find((row) => row.id === editor.item.id)
      : undefined;
  const hasSearch = query.trim().length > 0;

  const header = (
    <PageHeader
      actions={
        isAdmin ? (
          <Button
            disabled={items.isPending}
            onClick={() => open({ kind: "create" })}
          >
            Nuevo artículo
          </Button>
        ) : null
      }
      description="Artículos físicos compartidos por todas las líneas de negocio."
      title="Inventario"
    />
  );

  let list: React.ReactNode = null;
  if (items.isPending) {
    list = <CardGridSkeleton cards={4} />;
  } else if (items.error) {
    list = (
      <p className="text-destructive p-8 text-center text-sm" role="alert">
        No se pudo cargar el inventario: {items.error.message}
      </p>
    );
  } else {
    list = (
      <DataList
        aria-label="Artículos de inventario"
        card={(item) => ({
          amount: quantity(item.availableQuantity, item.canonicalUnit),
          badge: <StockBadges item={item} />,
          meta: "Disponible",
          subtitle: `Físico ${quantity(item.physicalQuantity, item.canonicalUnit)} · Reservado ${quantity(item.reservedQuantity, item.canonicalUnit)} · Mínimo ${quantity(item.lowStockThreshold, item.canonicalUnit)}`,
          title: item.name,
        })}
        columns={columns}
        empty={
          <div className="text-center">
            <Package
              aria-hidden="true"
              className="text-muted-foreground mx-auto mb-3 size-10"
            />
            <p className="text-sm font-medium">
              {hasSearch || filter !== "active"
                ? "No hay artículos que coincidan con los filtros"
                : "Sin artículos"}
            </p>
            <p className="text-muted-foreground mt-1 text-sm">
              {hasSearch || filter !== "active"
                ? "Prueba con otro filtro o nombre."
                : "Los artículos registrados aparecerán aquí."}
            </p>
          </div>
        }
        rowAction={{
          cardLabel: "Ver detalle",
          label: "Ver",
          onSelect: (item) => open({ kind: "detail", item }),
        }}
        rowKey={(item) => item.id}
        rows={rows}
        toolbar={
          <DataListToolbar
            filter={filter}
            filterLabel="Filtrar artículos"
            filters={filters}
            onFilterChange={(value) => {
              setFilter(value as InventoryFilter);
              if (value === "archived") {
                setIncludeArchived(true);
              }
            }}
            onSearchChange={setQuery}
            search={query}
            searchLabel="Buscar artículo por nombre"
            searchPlaceholder="Nombre del artículo…"
          />
        }
        total={(items.data ?? []).length}
      />
    );
  }

  return (
    <Page>
      {header}
      {list}
      {isAdmin ? <CutoverPanel /> : null}
      <ResponsiveDialog
        description="Cantidades, configuración e historial del artículo."
        onOpenChange={(visible) => {
          if (!(visible || pending)) {
            open(null);
          }
        }}
        open={editor !== null}
        title={editorTitle(editor)}
      >
        <div className="max-h-[70dvh] overflow-y-auto p-1">
          {error ? (
            <p className="text-destructive mb-4 text-sm" role="alert">
              {error}
            </p>
          ) : null}
          <InventoryEditorBody
            canRecordRemoval={canRecordRemoval}
            detail={detail}
            editor={editor}
            isAdmin={isAdmin}
            liveItem={liveItem}
            mutations={mutations}
            onClose={() => open(null)}
            onOpen={open}
          />
        </div>
      </ResponsiveDialog>
    </Page>
  );
}
