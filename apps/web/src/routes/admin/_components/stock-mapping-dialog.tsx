import { Button } from "@alina/ui/components/button";
import { FieldGroup } from "@alina/ui/components/field";
import { ResponsiveDialog } from "@alina/ui/components/responsive-dialog";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { ChoiceField, TextField } from "@/components/inventory/fields";
import { useTRPC } from "@/utils/trpc";
import { useOperationId } from "@/utils/use-operation-id";

export function StockMappingDialog({
  product,
  onClose,
}: {
  product: { id: string; name: string };
  onClose: () => void;
}) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const submission = useOperationId();
  const [itemId, setItemId] = useState("");
  const [quantityPerUnit, setQuantityPerUnit] = useState("1");
  const items = useQuery(trpc.inventory.list.queryOptions({}));
  const input = { productId: product.id, itemId, quantityPerUnit };
  const preview = useQuery(
    trpc.inventory.activationPreview.queryOptions(input, {
      enabled: Boolean(itemId && quantityPerUnit),
      retry: false,
    })
  );
  const activate = useMutation(
    trpc.inventory.activateDirectStock.mutationOptions({
      onSuccess: async () => {
        submission.reset();
        await queryClient.invalidateQueries({
          queryKey: trpc.products.pathKey(),
        });
        await queryClient.invalidateQueries({
          queryKey: trpc.inventory.pathKey(),
        });
        toast.success("Inventario vinculado al producto");
        onClose();
      },
    })
  );
  return (
    <ResponsiveDialog
      description="Reserva existencias al confirmar el pedido y descuéntalas una sola vez al entregar."
      onOpenChange={(open) => {
        if (!(open || activate.isPending)) {
          onClose();
        }
      }}
      open
      title={`Inventario de ${product.name}`}
    >
      <form
        className="flex max-h-[65vh] flex-col gap-4 overflow-y-auto"
        onSubmit={(event) => {
          event.preventDefault();
          if (preview.data?.canActivate) {
            activate.mutate({
              ...input,
              operationId: submission.forPayload(input),
            });
          }
        }}
      >
        <FieldGroup>
          <ChoiceField
            disabled={activate.isPending}
            label="Artículo físico"
            onChange={setItemId}
            options={(items.data ?? []).map((item) => ({
              value: item.id,
              label: `${item.name} (${item.canonicalUnit})`,
            }))}
            value={itemId}
          />
          <TextField
            disabled={activate.isPending}
            label="Cantidad del artículo por unidad vendida"
            onChange={setQuantityPerUnit}
            value={quantityPerUnit}
          />
        </FieldGroup>
        <p className="text-muted-foreground text-sm">
          Revisa las existencias recibidas antes de activar. Los pedidos
          anteriores deben estar resueltos. La disponibilidad manual se
          conserva.
        </p>
        {items.isPending || (itemId && preview.isPending) ? (
          <p role="status">Comprobando requisitos…</p>
        ) : null}
        {items.error || preview.error || activate.error ? (
          <p role="alert">
            {items.error?.message ??
              preview.error?.message ??
              activate.error?.message}
          </p>
        ) : null}
        {preview.data ? (
          <p className="text-muted-foreground text-sm">
            Contador anterior:{" "}
            {preview.data.legacyStockCount ?? "sin seguimiento"}. Disponibilidad
            manual: {preview.data.isAvailable ? "activada" : "desactivada"}. La
            activación no copia ese contador a las existencias físicas.
          </p>
        ) : null}
        {preview.data?.notes.length ? (
          <ul className="flex list-disc flex-col gap-2 pl-5 text-muted-foreground text-sm">
            {preview.data.notes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        ) : null}
        {preview.data?.blockers.length ? (
          <ul
            aria-label="Requisitos pendientes"
            className="flex list-disc flex-col gap-2 pl-5"
          >
            {preview.data.blockers.map((blocker) => (
              <li key={blocker}>{blocker}</li>
            ))}
          </ul>
        ) : null}
        <Button
          disabled={
            !preview.data?.canActivate ||
            preview.isFetching ||
            activate.isPending
          }
          type="submit"
        >
          {activate.isPending ? "Activando…" : "Activar inventario compartido"}
        </Button>
      </form>
    </ResponsiveDialog>
  );
}
