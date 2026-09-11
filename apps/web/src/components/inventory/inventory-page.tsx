import type { AppRouter } from "@alina/api/routers/index";
import { Badge } from "@alina/ui/components/badge";
import { Button } from "@alina/ui/components/button";
import {
  Card,
  CardContent,
  CardDescription,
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
import { useState } from "react";
import { toast } from "sonner";
import { useTRPC } from "@/utils/trpc";
import { CheckField } from "./fields";
import { ItemForm } from "./item-form";
import { ReceiptForm } from "./receipt-form";
import { displayQuantity, StockDetailView } from "./stock-detail";

type StockItem = inferRouterOutputs<AppRouter>["inventory"]["list"][number];
type Editor =
  | { kind: "create" }
  | { kind: "edit" | "receive" | "detail" | "archive"; item: StockItem }
  | null;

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
  if (editor?.kind === "archive") {
    title = `Archivar ${editor.item.name}`;
  }
  return title;
}

export function InventoryPage({ isAdmin }: { isAdmin: boolean }) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const [includeArchived, setIncludeArchived] = useState(false);
  const [editor, setEditor] = useState<Editor>(null);
  const [error, setError] = useState<string | null>(null);
  const items = useQuery(trpc.inventory.list.queryOptions({ includeArchived }));
  const detailId = editor?.kind === "detail" ? editor.item.id : "";
  const detail = useQuery(
    trpc.inventory.detail.queryOptions(
      { id: detailId },
      { enabled: Boolean(detailId) }
    )
  );
  const finish = async () => {
    await queryClient.invalidateQueries({ queryKey: trpc.inventory.pathKey() });
    setEditor(null);
    setError(null);
    toast.success("Inventario actualizado");
  };
  const fail = (failure: { message: string }) => setError(failure.message);
  const create = useMutation(
    trpc.inventory.create.mutationOptions({ onSuccess: finish, onError: fail })
  );
  const update = useMutation(
    trpc.inventory.update.mutationOptions({ onSuccess: finish, onError: fail })
  );
  const receive = useMutation(
    trpc.inventory.receive.mutationOptions({ onSuccess: finish, onError: fail })
  );
  const archive = useMutation(
    trpc.inventory.archive.mutationOptions({ onSuccess: finish, onError: fail })
  );
  const pending =
    create.isPending ||
    update.isPending ||
    receive.isPending ||
    archive.isPending;
  const open = (next: Editor) => {
    setError(null);
    setEditor(next);
  };
  return (
    <div className="flex flex-col gap-4 p-3 md:p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-bold text-xl">Inventario</h1>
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
          <article aria-label={item.name} key={item.id}>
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
                          Valor:{" "}
                          {displayQuantity(item.valuation.stockValue ?? "0")}{" "}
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
                <div className="flex flex-wrap gap-2">
                  <Button
                    onClick={() => open({ kind: "detail", item })}
                    size="sm"
                    variant="outline"
                  >
                    Ver detalle
                  </Button>
                  {isAdmin && !item.archived ? (
                    <>
                      <Button
                        onClick={() => open({ kind: "receive", item })}
                        size="sm"
                      >
                        Recibir
                      </Button>
                      <Button
                        onClick={() => open({ kind: "edit", item })}
                        size="sm"
                        variant="outline"
                      >
                        Editar
                      </Button>
                      <Button
                        onClick={() => open({ kind: "archive", item })}
                        size="sm"
                        variant="outline"
                      >
                        Archivar
                      </Button>
                    </>
                  ) : null}
                </div>
              </CardContent>
            </Card>
          </article>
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
            <p className="mb-4 text-destructive text-sm" role="alert">
              {error}
            </p>
          ) : null}
          {editor?.kind === "create" ? (
            <ItemForm
              onCancel={() => open(null)}
              onSubmit={(input) => create.mutate(input)}
              pending={pending}
            />
          ) : null}
          {editor?.kind === "edit" ? (
            <ItemForm
              initial={editor.item}
              onCancel={() => open(null)}
              onSubmit={(input) =>
                update.mutate({ ...input, id: editor.item.id })
              }
              pending={pending}
            />
          ) : null}
          {editor?.kind === "receive" ? (
            <ReceiptForm
              item={editor.item}
              onCancel={() => open(null)}
              onSubmit={(input) => receive.mutate(input)}
              pending={pending}
            />
          ) : null}
          {editor?.kind === "detail" && detail.isPending ? (
            <p>Cargando detalle…</p>
          ) : null}
          {editor?.kind === "detail" && detail.error ? (
            <p role="alert">{detail.error.message}</p>
          ) : null}
          {editor?.kind === "detail" && detail.data ? (
            <StockDetailView isAdmin={isAdmin} item={detail.data} />
          ) : null}
          {editor?.kind === "archive" ? (
            <div className="flex flex-col gap-4">
              <p>
                Se conservarán las cantidades, los lotes y el historial. El
                artículo dejará de aceptar recepciones.
              </p>
              <Button
                disabled={pending}
                onClick={() => archive.mutate({ id: editor.item.id })}
              >
                Confirmar archivo
              </Button>
              <Button
                disabled={pending}
                onClick={() => open(null)}
                variant="outline"
              >
                Cancelar
              </Button>
            </div>
          ) : null}
        </div>
      </ResponsiveDialog>
    </div>
  );
}
