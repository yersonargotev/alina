import type { AppRouter } from "@alina/api/routers/index";
import { Badge } from "@alina/ui/components/badge";
import { Button } from "@alina/ui/components/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@alina/ui/components/card";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@alina/ui/components/empty";
import { ResponsiveDialog } from "@alina/ui/components/responsive-dialog";
import { CardGridSkeleton } from "@alina/ui/components/skeletons/card-grid-skeleton";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { inferRouterOutputs } from "@trpc/server";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { useTRPC } from "@/utils/trpc";

import { CorrectionForm } from "./correction-form";
import { CutoverPanel } from "./cutover-panel";
import { CheckField } from "./fields";
import { ItemForm } from "./item-form";
import { ReceiptForm } from "./receipt-form";
import { RemovalForm } from "./removal-form";
import { displayQuantity, StockDetailView } from "./stock-detail";

type StockItem = inferRouterOutputs<AppRouter>["inventory"]["list"][number];
type Editor =
  | { kind: "create" }
  | {
      kind: "edit" | "receive" | "remove" | "detail" | "archive" | "correct";
      item: StockItem;
    }
  | null;

function InventoryCutoverSection({ isAdmin }: { isAdmin: boolean }) {
  if (!isAdmin) {
    return null;
  }
  return <CutoverPanel />;
}

function editorTitle(editor: Editor): string {
  let title = "Detalle de inventario";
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

function InventoryItemCard({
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
  return (
    <article aria-label={item.name}>
      <Card className="h-full">
        <CardHeader>
          <CardTitle>{item.name}</CardTitle>
          <CardDescription>
            Unidad: {item.canonicalUnit} · Incremento:{" "}
            {displayQuantity(item.increment)}
          </CardDescription>
          <div className="flex flex-wrap gap-2">
            {item.archived ? (
              <Badge variant="secondary">Archivado</Badge>
            ) : null}
            {item.lowStock ? (
              <Badge variant="destructive">Stock bajo</Badge>
            ) : null}
            {item.lots.some((lot) => lot.upcomingExpiry) ? (
              <Badge variant="secondary">Próximo a vencer</Badge>
            ) : null}
          </div>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <div className="flex flex-col gap-1 text-sm">
            <p>
              Físico: {displayQuantity(item.physicalQuantity)}{" "}
              {item.canonicalUnit}
            </p>
            <p>
              Disponible: {displayQuantity(item.availableQuantity)}{" "}
              {item.canonicalUnit}
            </p>
            <p>
              Reservado: {displayQuantity(item.reservedQuantity)}{" "}
              {item.canonicalUnit}
            </p>
            <p>
              Vencido: {displayQuantity(item.expiredQuantity)}{" "}
              {item.canonicalUnit}
            </p>
            <p>
              Elegibilidad desconocida:{" "}
              {displayQuantity(item.unknownEligibilityQuantity)}{" "}
              {item.canonicalUnit}
            </p>
            <p>
              Mínimo: {displayQuantity(item.lowStockThreshold)}{" "}
              {item.canonicalUnit}
            </p>
            <p>Alerta de vencimiento: {item.expiryAlertDays} días</p>
          </div>
          {isAdmin && item.valuation ? (
            <div className="text-sm">
              {item.valuation.status === "incomplete" ? (
                <p>Valoración incompleta</p>
              ) : (
                <>
                  <p>
                    Valor: {displayQuantity(item.valuation.stockValue ?? "0")}{" "}
                    centavos USD
                  </p>
                  <p>
                    Costo promedio:{" "}
                    {displayQuantity(item.valuation.averageCost ?? "0")}{" "}
                    centavos USD / {item.canonicalUnit}
                  </p>
                </>
              )}
            </div>
          ) : null}
        </CardContent>
        <CardFooter className="flex-wrap gap-2">
          <Button
            onClick={() => onOpen({ kind: "detail", item })}
            size="sm"
            variant="outline"
          >
            Ver detalle
          </Button>
          {isAdmin && !item.archived ? (
            <>
              <Button
                onClick={() => onOpen({ kind: "receive", item })}
                size="sm"
              >
                Recibir
              </Button>
              <Button
                onClick={() => onOpen({ kind: "correct", item })}
                size="sm"
                variant="outline"
              >
                Corregir inventario
              </Button>
              <Button
                onClick={() => onOpen({ kind: "edit", item })}
                size="sm"
                variant="outline"
              >
                Editar
              </Button>
              <Button
                onClick={() => onOpen({ kind: "archive", item })}
                size="sm"
                variant="outline"
              >
                Archivar
              </Button>
            </>
          ) : null}
          {canRecordRemoval && !item.archived ? (
            <Button
              onClick={() => onOpen({ kind: "remove", item })}
              size="sm"
              variant="outline"
            >
              Retirar
            </Button>
          ) : null}
        </CardFooter>
      </Card>
    </article>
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
  detail,
  editor,
  isAdmin,
  mutations,
  onClose,
}: {
  detail: InventoryDetailQuery;
  editor: Editor;
  isAdmin: boolean;
  mutations: InventoryMutations;
  onClose: () => void;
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
        <InventoryDetailPanel
          detail={detail}
          isAdmin={isAdmin}
          mutations={mutations}
        />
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
      { refetchInterval: 5000 }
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
  return (
    <div className="flex flex-col gap-4 p-3 md:p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold">Inventario</h1>
          <p className="text-muted-foreground text-sm">
            Artículos físicos compartidos por todas las líneas de negocio.
          </p>
        </div>
        {isAdmin ? (
          <Button
            disabled={items.isPending}
            onClick={() => open({ kind: "create" })}
          >
            Nuevo artículo
          </Button>
        ) : null}
      </div>
      <CheckField
        checked={includeArchived}
        label="Mostrar archivados"
        onChange={setIncludeArchived}
      />
      <InventoryCutoverSection isAdmin={isAdmin} />
      {items.isPending ? <CardGridSkeleton cards={4} /> : null}
      {items.error ? (
        <p role="alert">
          No se pudo cargar el inventario: {items.error.message}
        </p>
      ) : null}
      {items.data?.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>Sin artículos</EmptyTitle>
            <EmptyDescription>
              Los artículos registrados aparecerán aquí.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : null}
      <div className="grid gap-3 lg:grid-cols-2 xl:grid-cols-3">
        {items.data?.map((item) => (
          <InventoryItemCard
            canRecordRemoval={canRecordRemoval}
            isAdmin={isAdmin}
            item={item}
            key={item.id}
            onOpen={open}
          />
        ))}
      </div>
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
            detail={detail}
            editor={editor}
            isAdmin={isAdmin}
            mutations={mutations}
            onClose={() => open(null)}
          />
        </div>
      </ResponsiveDialog>
    </div>
  );
}
