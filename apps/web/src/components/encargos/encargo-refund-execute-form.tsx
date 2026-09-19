import { Button } from "@alina/ui/components/button";
import { Input } from "@alina/ui/components/input";
import { Label } from "@alina/ui/components/label";
import { formatPrice } from "@alina/ui/lib/utils";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Banknote, CreditCard, Send } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { useTRPC } from "@/utils/trpc";
import { useOperationId } from "@/utils/use-operation-id";

type PaymentMethod = "efectivo" | "tarjeta" | "transferencia";

const PAYMENT_METHODS: Array<{
  icon: typeof Banknote;
  label: string;
  value: PaymentMethod;
}> = [
  { value: "efectivo", label: "Efectivo", icon: Banknote },
  { value: "tarjeta", label: "Tarjeta", icon: CreditCard },
  { value: "transferencia", label: "Transferencia", icon: Send },
];

export function EncargoRefundExecuteForm({
  amount,
  authorizationId,
  collectionDefault,
  encargoId,
}: {
  amount: number;
  authorizationId: string;
  collectionDefault: "pickup" | "delivery";
  encargoId: string;
}) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const submission = useOperationId();
  const [method, setMethod] = useState<PaymentMethod>("efectivo");
  const [channel, setChannel] = useState<"pickup" | "delivery">(
    collectionDefault
  );
  const [collectorName, setCollectorName] = useState("");
  const [reference, setReference] = useState("");
  const [occurredAt, setOccurredAt] = useState("");
  const shiftQuery = useQuery(trpc.cashShifts.getCurrent.queryOptions());
  const detailKey = trpc.encargos.detail.queryKey({ id: encargoId });
  const listKey = trpc.encargos.list.queryKey();
  const shiftKey = trpc.cashShifts.getCurrent.queryKey();

  const execute = useMutation(
    trpc.encargos.executeRefund.mutationOptions({
      onSuccess: async (_result, variables) => {
        submission.reset(variables.operationId);
        toast.success("Devolución ejecutada");
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: detailKey }),
          queryClient.invalidateQueries({ queryKey: listKey }),
          queryClient.invalidateQueries({ queryKey: shiftKey }),
        ]);
      },
      onError: (error) => {
        toast.error(error.message);
      },
    })
  );

  const handleSubmit = () => {
    if (!shiftQuery.data?.shift) {
      toast.error("Abra un turno de caja para ejecutar la devolución");
      return;
    }
    if (channel === "delivery" && collectorName.trim() === "") {
      toast.error("Identifique a quien entrega la devolución a domicilio");
      return;
    }
    execute.mutate(
      submission.withId({
        authorizationId,
        amount,
        paymentMethod: method,
        collectionChannel: channel,
        cashShiftId: shiftQuery.data.shift.id,
        ...(channel === "delivery"
          ? { collectorName: collectorName.trim() }
          : {}),
        ...(reference.trim() ? { reference: reference.trim() } : {}),
        ...(occurredAt
          ? { occurredAt: new Date(occurredAt).toISOString() }
          : {}),
      })
    );
  };

  return (
    <div className="grid gap-3">
      <p className="text-sm">
        Autorizado: <span className="font-medium">${formatPrice(amount)}</span>
      </p>
      {shiftQuery.data?.shift ? null : (
        <p className="text-amber-700 text-sm dark:text-amber-400">
          Abra un turno de caja antes de devolver el dinero.
        </p>
      )}
      <fieldset className="grid gap-1.5">
        <legend className="font-medium text-xs">Método de devolución</legend>
        <div className="flex flex-wrap gap-2">
          {PAYMENT_METHODS.map((option) => {
            const Icon = option.icon;
            const selected = method === option.value;
            return (
              <Button
                aria-pressed={selected}
                key={option.value}
                onClick={() => setMethod(option.value)}
                size="sm"
                type="button"
                variant={selected ? "default" : "outline"}
              >
                <Icon aria-hidden="true" className="size-4" />
                {option.label}
              </Button>
            );
          })}
        </div>
      </fieldset>
      <fieldset className="grid gap-1.5">
        <legend className="font-medium text-xs">
          Entrega de la devolución
        </legend>
        <div className="flex flex-wrap gap-2">
          <Button
            aria-pressed={channel === "pickup"}
            onClick={() => setChannel("pickup")}
            size="sm"
            type="button"
            variant={channel === "pickup" ? "default" : "outline"}
          >
            En tienda
          </Button>
          <Button
            aria-pressed={channel === "delivery"}
            onClick={() => setChannel("delivery")}
            size="sm"
            type="button"
            variant={channel === "delivery" ? "default" : "outline"}
          >
            Domicilio
          </Button>
        </div>
      </fieldset>
      {channel === "delivery" ? (
        <div className="grid gap-1.5">
          <Label htmlFor="encargo-refund-collector">Quien entrega</Label>
          <Input
            id="encargo-refund-collector"
            onChange={(event) => setCollectorName(event.target.value)}
            placeholder="Nombre de quien lleva el dinero"
            value={collectorName}
          />
        </div>
      ) : null}
      <div className="grid gap-1.5">
        <Label htmlFor="encargo-refund-reference">Referencia (opcional)</Label>
        <Input
          id="encargo-refund-reference"
          onChange={(event) => setReference(event.target.value)}
          placeholder="Comprobante o nota"
          value={reference}
        />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="encargo-refund-occurred">
          Hora de la devolución (opcional)
        </Label>
        <Input
          id="encargo-refund-occurred"
          onChange={(event) => setOccurredAt(event.target.value)}
          type="datetime-local"
          value={occurredAt}
        />
      </div>
      <Button
        disabled={execute.isPending || !shiftQuery.data?.shift}
        onClick={handleSubmit}
      >
        {execute.isPending ? "Ejecutando..." : "Ejecutar devolución"}
      </Button>
    </div>
  );
}
