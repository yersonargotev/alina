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

import { NATIVE_SELECT_CLASS } from "./encargo-copy";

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

type PreparedDestination = "another_sale" | "own_consumption" | "waste";

export function EncargoCancelPreparedForm({
  collectedAmount,
  encargoId,
  outputs,
}: {
  collectedAmount: number;
  encargoId: string;
  outputs: {
    actualOutput: string;
    lotId: string | null;
    orderItemId: string;
    productName: string;
  }[];
}) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const submission = useOperationId();
  const [amount, setAmount] = useState(
    collectedAmount > 0 ? String(collectedAmount / 100) : "0"
  );
  const [reason, setReason] = useState("");
  const [destinations, setDestinations] = useState<
    Record<string, PreparedDestination>
  >(() =>
    Object.fromEntries(
      outputs.map((row) => [row.orderItemId, "another_sale" as const])
    )
  );
  const detailKey = trpc.encargos.detail.queryKey({ id: encargoId });
  const listKey = trpc.encargos.list.queryKey();
  const cancel = useMutation(
    trpc.encargos.cancelPrepared.mutationOptions({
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
        dispositions: outputs.flatMap((row) => {
          if (row.actualOutput === "0.000000" || row.actualOutput === "0") {
            return [];
          }
          return [
            {
              orderItemId: row.orderItemId,
              allocations: [
                {
                  destination: destinations[row.orderItemId] ?? "another_sale",
                  quantity: row.actualOutput,
                  lotId: row.lotId,
                },
              ],
            },
          ];
        }),
      })
    );
  };

  return (
    <div className="grid gap-3">
      <p className="text-muted-foreground text-sm">
        Cancela el encargo con preparación. Asigne la salida real; los insumos
        ya usados no se descuentan otra vez.
      </p>
      {outputs.map((row) => (
        <div className="grid gap-1.5" key={row.orderItemId}>
          <Label htmlFor={`prep-dest-${row.orderItemId}`}>
            {row.productName} · salida {row.actualOutput}
          </Label>
          {row.actualOutput === "0.000000" || row.actualOutput === "0" ? (
            <p className="text-muted-foreground text-xs">
              Sin producto terminado. La pérdida de insumos queda registrada.
            </p>
          ) : (
            <select
              className={NATIVE_SELECT_CLASS}
              id={`prep-dest-${row.orderItemId}`}
              onChange={(event) => {
                const destination = event.target.value as PreparedDestination;
                setDestinations((prev) => ({
                  ...prev,
                  [row.orderItemId]: destination,
                }));
              }}
              value={destinations[row.orderItemId] ?? "another_sale"}
            >
              <option value="another_sale">Otra venta</option>
              <option value="waste">Desperdicio</option>
              <option value="own_consumption">Consumo propio</option>
            </select>
          )}
        </div>
      ))}
      <div className="grid gap-1.5">
        <Label htmlFor="encargo-cancel-prepared-amount">Monto a devolver</Label>
        <Input
          id="encargo-cancel-prepared-amount"
          inputMode="decimal"
          onChange={(event) => setAmount(event.target.value)}
          placeholder={`Hasta $${formatPrice(collectedAmount)}`}
          value={amount}
        />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="encargo-cancel-prepared-reason">Motivo</Label>
        <Input
          id="encargo-cancel-prepared-reason"
          onChange={(event) => setReason(event.target.value)}
          placeholder="Por qué se cancela y se retiene o devuelve"
          value={reason}
        />
      </div>
      <Button disabled={cancel.isPending} onClick={handleSubmit}>
        {cancel.isPending ? "Cancelando..." : "Cancelar encargo preparado"}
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
