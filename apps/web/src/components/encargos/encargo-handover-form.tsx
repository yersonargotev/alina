import { Button } from "@alina/ui/components/button";
import { Input } from "@alina/ui/components/input";
import { Label } from "@alina/ui/components/label";
import { formatPrice } from "@alina/ui/lib/utils";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";

import { useTRPC } from "@/utils/trpc";
import { useOperationId } from "@/utils/use-operation-id";
import { formatEventTime } from "./encargo-copy";

type HandoverStatus = "pending" | "dispatched" | "completed";

export function EncargoHandoverPanel({
  canDispatch,
  canComplete,
  encargo,
}: {
  canComplete: boolean;
  canDispatch: boolean;
  encargo: {
    agreement: { revisionId: string };
    fulfillmentChannel: "pickup" | "delivery";
    handover: {
      events: Array<{
        actorId: string;
        id: string;
        kind: "dispatch" | "complete";
        notes: string | null;
        occurredAt: Date | string;
      }>;
      status: HandoverStatus;
    };
    id: string;
    payment: { balance: number };
    preparation: { status: "pending" | "scheduled" | "in_progress" | "ready" };
  };
}) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const operations = useOperationId();
  const [notes, setNotes] = useState("");
  const ready = encargo.preparation.status === "ready";
  const unpaid = encargo.payment.balance > 0;
  const completed = encargo.handover.status === "completed";
  const dispatched = encargo.handover.status === "dispatched";
  const homeDelivery = encargo.fulfillmentChannel === "delivery";

  const invalidate = async () => {
    await Promise.all([
      queryClient.invalidateQueries({
        queryKey: trpc.encargos.detail.queryKey({ id: encargo.id }),
      }),
      queryClient.invalidateQueries({
        queryKey: trpc.encargos.list.queryKey(),
      }),
    ]);
  };

  const dispatch = useMutation(
    trpc.encargos.dispatch.mutationOptions({
      onSuccess: async () => {
        operations.reset();
        setNotes("");
        toast.success("Despacho registrado. Aún no es entrega al cliente.");
        await invalidate();
      },
      onError: (error) => toast.error(error.message),
    })
  );
  const complete = useMutation(
    trpc.encargos.completeHandover.mutationOptions({
      onSuccess: async () => {
        operations.reset();
        setNotes("");
        toast.success("Entrega al cliente completada");
        await invalidate();
      },
      onError: (error) => toast.error(error.message),
    })
  );

  const payload = {
    encargoId: encargo.id,
    expectedRevisionId: encargo.agreement.revisionId,
    ...(notes.trim() ? { notes: notes.trim() } : {}),
  };

  return (
    <div className="grid gap-3 text-sm">
      {encargo.handover.events.length ? (
        encargo.handover.events.map((event) => (
          <div className="rounded-md border px-3 py-2" key={event.id}>
            <p className="font-medium">
              {event.kind === "dispatch"
                ? "Despacho a domicilio"
                : "Entrega al cliente"}
            </p>
            <p className="text-muted-foreground text-xs">
              {formatEventTime(event.occurredAt)}
              {event.notes ? ` · ${event.notes}` : ""}
            </p>
          </div>
        ))
      ) : (
        <p className="text-muted-foreground">
          El despacho no prueba el pago ni la recepción. La entrega se completa
          cuando el saldo está en cero.
        </p>
      )}
      {completed ? (
        <p className="text-muted-foreground text-xs">
          La salida física ya se registró. Los cobros no se vuelven a aplicar.
        </p>
      ) : null}
      {unpaid && !completed ? (
        <p className="text-amber-700 text-sm dark:text-amber-400">
          Saldo pendiente: ${formatPrice(encargo.payment.balance)}. Caja o admin
          debe registrar el cobro antes de completar la entrega.
        </p>
      ) : null}
      {canDispatch || canComplete ? (
        <div className="grid gap-1.5">
          <Label htmlFor="encargo-handover-notes">Nota (opcional)</Label>
          <Input
            disabled={completed}
            id="encargo-handover-notes"
            onChange={(event) => setNotes(event.target.value)}
            value={notes}
          />
        </div>
      ) : null}
      {canDispatch && homeDelivery && !dispatched && !completed ? (
        <Button
          disabled={dispatch.isPending || !ready}
          onClick={() => dispatch.mutate(operations.withId(payload))}
          variant="outline"
        >
          {dispatch.isPending ? "Registrando..." : "Despachar a domicilio"}
        </Button>
      ) : null}
      {canComplete && !completed ? (
        <Button
          disabled={complete.isPending || unpaid || !ready}
          onClick={() => complete.mutate(operations.withId(payload))}
        >
          {complete.isPending ? "Completando..." : "Completar entrega"}
        </Button>
      ) : null}
    </div>
  );
}
