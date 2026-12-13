import { Button } from "@alina/ui/components/button";
import { ResponsiveDialog } from "@alina/ui/components/responsive-dialog";
import { useQuery } from "@tanstack/react-query";

import { useTRPC } from "@/utils/trpc";

import { PriceHistoryEntries } from "./price-history";

export function PriceHistoryDialog({
  product,
  onClose,
}: {
  product: { id: string; name: string };
  onClose: () => void;
}) {
  const trpc = useTRPC();
  const history = useQuery(
    trpc.products.priceHistory.queryOptions({ productId: product.id })
  );

  return (
    <ResponsiveDialog
      description="Precio inicial y cambios registrados del producto y sus opciones. Los precios anteriores al registro del historial no están disponibles."
      onOpenChange={(open) => {
        if (!open) {
          onClose();
        }
      }}
      open
      title={`Historial de precios — ${product.name}`}
    >
      {history.isPending ? (
        <output className="block">Cargando historial…</output>
      ) : null}
      {history.isError ? (
        <div className="flex flex-col gap-2">
          <p role="alert">No se pudo cargar el historial.</p>
          <Button onClick={() => history.refetch()} variant="outline">
            Reintentar
          </Button>
        </div>
      ) : null}
      {history.data ? <PriceHistoryEntries entries={history.data} /> : null}
    </ResponsiveDialog>
  );
}
