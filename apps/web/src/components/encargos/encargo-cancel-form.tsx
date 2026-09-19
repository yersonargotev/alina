import { Button } from "@alina/ui/components/button";
import { Input } from "@alina/ui/components/input";
import { Label } from "@alina/ui/components/label";
import { formatPrice } from "@alina/ui/lib/utils";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";

import { parseCashToCents } from "@/routes/caja/cierre.helpers";
import { useTRPC } from "@/utils/trpc";
import { useOperationId } from "@/utils/use-operation-id";

export function EncargoCancelForm({
  collectedAmount,
  encargoId,
}: {
  collectedAmount: number;
  encargoId: string;
}) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const submission = useOperationId();
  const [amount, setAmount] = useState(
    collectedAmount > 0 ? String(collectedAmount / 100) : "0"
  );
  const [reason, setReason] = useState("");
  const detailKey = trpc.encargos.detail.queryKey({ id: encargoId });
  const listKey = trpc.encargos.list.queryKey();

  const cancel = useMutation(
    trpc.encargos.cancelUnprepared.mutationOptions({
      onSuccess: async (result, variables) => {
        submission.reset(variables.operationId);
        toast.success(
          result.refundAuthorization?.status === "pending"
            ? "Encargo cancelado. Caja debe ejecutar la devolución."
            : "Encargo cancelado. El dinero queda retenido."
        );
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: detailKey }),
          queryClient.invalidateQueries({ queryKey: listKey }),
        ]);
      },
      onError: (error) => {
        toast.error(error.message);
      },
    })
  );

  const handleSubmit = () => {
    const cents = parseCashToCents(amount);
    if (cents === null || cents < 0) {
      toast.error("Ingrese un monto de devolución válido");
      return;
    }
    if (cents > collectedAmount) {
      toast.error("El monto supera lo cobrado");
      return;
    }
    if (reason.trim() === "") {
      toast.error("Indique el motivo de la retención o devolución");
      return;
    }
    cancel.mutate(
      submission.withId({
        encargoId,
        refundAmount: cents,
        reason: reason.trim(),
      })
    );
  };

  return (
    <div className="grid gap-3">
      <p className="text-muted-foreground text-sm">
        Cancela el encargo sin preparación. Las reservas no usadas se liberan y
        el acuerdo se conserva.
      </p>
      <div className="grid gap-1.5">
        <Label htmlFor="encargo-cancel-amount">Monto a devolver</Label>
        <Input
          id="encargo-cancel-amount"
          inputMode="decimal"
          onChange={(event) => setAmount(event.target.value)}
          placeholder={`Hasta $${formatPrice(collectedAmount)}`}
          value={amount}
        />
        <p className="text-muted-foreground text-xs">
          0 retiene todo lo cobrado. Un monto parcial o total queda pendiente
          para caja.
        </p>
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="encargo-cancel-reason">Motivo</Label>
        <Input
          id="encargo-cancel-reason"
          onChange={(event) => setReason(event.target.value)}
          placeholder="Por qué se cancela y se retiene o devuelve"
          value={reason}
        />
      </div>
      <Button disabled={cancel.isPending} onClick={handleSubmit}>
        {cancel.isPending ? "Cancelando..." : "Cancelar encargo"}
      </Button>
    </div>
  );
}

export function EncargoAuthorizeRefundForm({
  collectedAmount,
  encargoId,
  refundableAmount,
  refundedAmount,
}: {
  collectedAmount: number;
  encargoId: string;
  refundableAmount?: number;
  refundedAmount: number;
}) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const submission = useOperationId();
  const refundable =
    refundableAmount ?? Math.max(0, collectedAmount - refundedAmount);
  const [amount, setAmount] = useState(
    refundable > 0 ? String(refundable / 100) : "0"
  );
  const [reason, setReason] = useState("");
  const detailKey = trpc.encargos.detail.queryKey({ id: encargoId });
  const listKey = trpc.encargos.list.queryKey();

  const authorize = useMutation(
    trpc.encargos.authorizeRefund.mutationOptions({
      onSuccess: async (result, variables) => {
        submission.reset(variables.operationId);
        toast.success(
          result.refundAuthorization?.status === "pending"
            ? "Autorización actualizada. Caja debe ejecutarla."
            : "Autorización actualizada. El dinero queda retenido."
        );
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: detailKey }),
          queryClient.invalidateQueries({ queryKey: listKey }),
        ]);
      },
      onError: (error) => {
        toast.error(error.message);
      },
    })
  );

  const handleSubmit = () => {
    const cents = parseCashToCents(amount);
    if (cents === null || cents < 0) {
      toast.error("Ingrese un monto de devolución válido");
      return;
    }
    if (cents > refundable) {
      toast.error("El monto supera lo cobrado");
      return;
    }
    if (reason.trim() === "") {
      toast.error("Indique el motivo de la retención o devolución");
      return;
    }
    authorize.mutate(
      submission.withId({
        encargoId,
        amount: cents,
        reason: reason.trim(),
      })
    );
  };

  return (
    <div className="grid gap-3">
      <p className="text-muted-foreground text-sm">
        Reemplaza la autorización pendiente. Caja solo puede ejecutar el monto
        vigente una vez.
      </p>
      <div className="grid gap-1.5">
        <Label htmlFor="encargo-authorize-amount">Monto a devolver</Label>
        <Input
          id="encargo-authorize-amount"
          inputMode="decimal"
          onChange={(event) => setAmount(event.target.value)}
          placeholder={`Hasta $${formatPrice(refundable)}`}
          value={amount}
        />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="encargo-authorize-reason">Motivo</Label>
        <Input
          id="encargo-authorize-reason"
          onChange={(event) => setReason(event.target.value)}
          placeholder="Por qué cambia la devolución o retención"
          value={reason}
        />
      </div>
      <Button disabled={authorize.isPending} onClick={handleSubmit}>
        {authorize.isPending ? "Autorizando..." : "Actualizar autorización"}
      </Button>
    </div>
  );
}
