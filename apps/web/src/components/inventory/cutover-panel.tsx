import { Badge } from "@alina/ui/components/badge";
import { Button } from "@alina/ui/components/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@alina/ui/components/card";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { useTRPC } from "@/utils/trpc";
import { useOperationId } from "@/utils/use-operation-id";

const TRACKING_LABEL = {
  untracked: "Sin seguimiento",
  legacy_tracked: "Contador anterior",
  direct_stock: "Existencias físicas",
  recipe: "Receta",
} as const;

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
    <Card>
      <CardHeader>
        <CardTitle>
          <h2 className="text-sm font-medium">Corte de inventario</h2>
        </CardTitle>
        <CardDescription>
          Revisa cada producto, incluida la cantidad cero. El contador de cocina
          no representa insumos. Los pedidos ya descontados se resuelven en el
          flujo autorizado; no se cancelan solos ni se vuelven a descontar.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {review.isPending ? (
          <output className="block">Revisando catálogo…</output>
        ) : null}
        {review.error ? <p role="alert">{review.error.message}</p> : null}
        {data ? (
          <>
            <div className="flex flex-wrap gap-2">
              <Badge variant={data.finalized ? "secondary" : "outline"}>
                {data.finalized ? "Corte cerrado" : "Corte abierto"}
              </Badge>
              <Badge
                variant={
                  data.rollback.beforeWrites ? "secondary" : "destructive"
                }
              >
                {data.rollback.beforeWrites
                  ? "Se puede revertir antes de movimientos nuevos"
                  : "Hay movimientos: conserva el historial"}
              </Badge>
            </div>
            <p className="text-muted-foreground text-sm">
              Restaurar una copia anterior de la base de datos no es un rollback
              de la aplicación.
            </p>
            {data.blockers.length ? (
              <ul
                aria-label="Pendientes del corte"
                className="flex list-disc flex-col gap-2 pl-5 text-sm"
              >
                {data.blockers.map((blocker) => (
                  <li key={blocker}>{blocker}</li>
                ))}
              </ul>
            ) : (
              <p className="text-sm">
                El catálogo está listo para cerrar el corte.
              </p>
            )}
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <caption className="sr-only">
                  Revisión de productos para el corte
                </caption>
                <thead>
                  <tr>
                    <th className="py-2 pr-3">Producto</th>
                    <th className="py-2 pr-3">Seguimiento</th>
                    <th className="py-2 pr-3">Contador</th>
                    <th className="py-2">Notas</th>
                  </tr>
                </thead>
                <tbody>
                  {data.products.map((row) => (
                    <tr key={row.productId}>
                      <td className="py-2 pr-3">{row.name}</td>
                      <td className="py-2 pr-3">
                        {TRACKING_LABEL[row.tracking]}
                      </td>
                      <td className="py-2 pr-3">
                        {row.legacyStockCount ?? "nulo"}
                      </td>
                      <td className="py-2">
                        {[...row.notes, ...row.blockers].join(" ") || "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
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
      </CardContent>
    </Card>
  );
}
