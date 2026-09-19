import { Button } from "@alina/ui/components/button";
import { Input } from "@alina/ui/components/input";
import { Label } from "@alina/ui/components/label";
import { formatPrice } from "@alina/ui/lib/utils";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Banknote, CreditCard, Send } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { parseCashToCents } from "@/routes/caja/cierre.helpers";
import { useTRPC } from "@/utils/trpc";
import { useOperationId } from "@/utils/use-operation-id";

type PaymentMethod = "efectivo" | "tarjeta" | "transferencia";
type CollectionChannel = "pickup" | "delivery";

const PAYMENT_METHODS: Array<{
  icon: typeof Banknote;
  label: string;
  value: PaymentMethod;
}> = [
  { value: "efectivo", label: "Efectivo", icon: Banknote },
  { value: "tarjeta", label: "Tarjeta", icon: CreditCard },
  { value: "transferencia", label: "Transferencia", icon: Send },
];

export function EncargoPaymentForm({
  balance,
  collectionDefault,
  encargoId,
}: {
  balance: number;
  collectionDefault: CollectionChannel;
  encargoId: string;
}) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const submission = useOperationId();
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<PaymentMethod>("efectivo");
  const [channel, setChannel] = useState<CollectionChannel>(collectionDefault);
  const [collectorName, setCollectorName] = useState("");
  const [reference, setReference] = useState("");
  const [occurredAt, setOccurredAt] = useState("");

  const shiftQuery = useQuery(trpc.cashShifts.getCurrent.queryOptions());
  const detailKey = trpc.encargos.detail.queryKey({ id: encargoId });
  const listKey = trpc.encargos.list.queryKey();
  const shiftKey = trpc.cashShifts.getCurrent.queryKey();

  const recordPayment = useMutation(
    trpc.encargos.recordPayment.mutationOptions({
      onSuccess: async (result, variables) => {
        submission.reset(variables.operationId);
        setAmount("");
        setCollectorName("");
        setReference("");
        setOccurredAt("");
        toast.success(
          result.payment.balance === 0 ? "Saldo cobrado" : "Adelanto registrado"
        );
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
    const cents = parseCashToCents(amount);
    if (cents === null || cents <= 0) {
      toast.error("Ingrese un monto válido");
      return;
    }
    if (cents > balance) {
      toast.error("El monto supera el saldo pendiente");
      return;
    }
    if (!shiftQuery.data?.shift) {
      toast.error("Abra un turno de caja para registrar el cobro");
      return;
    }
    if (channel === "delivery" && collectorName.trim() === "") {
      toast.error("Identifique a quien recauda el cobro a domicilio");
      return;
    }
    const payload = {
      encargoId,
      amount: cents,
      paymentMethod: method,
      collectionChannel: channel,
      cashShiftId: shiftQuery.data.shift.id,
      ...(channel === "delivery"
        ? { collectorName: collectorName.trim() }
        : {}),
      ...(reference.trim() ? { reference: reference.trim() } : {}),
      ...(occurredAt ? { occurredAt: new Date(occurredAt).toISOString() } : {}),
    };
    recordPayment.mutate(submission.withId(payload));
  };

  return (
    <div className="grid gap-3">
      {shiftQuery.data?.shift ? null : (
        <p className="text-amber-700 text-sm dark:text-amber-400">
          Abra un turno de caja antes de registrar un cobro.
        </p>
      )}
      <div className="grid gap-1.5">
        <Label htmlFor="encargo-payment-amount">Monto a cobrar</Label>
        <Input
          id="encargo-payment-amount"
          inputMode="decimal"
          onChange={(event) => setAmount(event.target.value)}
          placeholder={`Hasta $${formatPrice(balance)}`}
          value={amount}
        />
      </div>
      <fieldset className="grid gap-1.5">
        <legend className="font-medium text-xs">Método</legend>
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
        <legend className="font-medium text-xs">Cobro</legend>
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
            Recaudador a domicilio
          </Button>
        </div>
      </fieldset>
      {channel === "delivery" ? (
        <div className="grid gap-1.5">
          <Label htmlFor="encargo-payment-collector">Recaudador</Label>
          <Input
            id="encargo-payment-collector"
            onChange={(event) => setCollectorName(event.target.value)}
            placeholder="Nombre de quien cobra"
            value={collectorName}
          />
        </div>
      ) : null}
      <div className="grid gap-1.5">
        <Label htmlFor="encargo-payment-reference">Referencia (opcional)</Label>
        <Input
          id="encargo-payment-reference"
          onChange={(event) => setReference(event.target.value)}
          placeholder="Comprobante, nota o número"
          value={reference}
        />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="encargo-payment-occurred">
          Hora del cobro (opcional)
        </Label>
        <Input
          id="encargo-payment-occurred"
          onChange={(event) => setOccurredAt(event.target.value)}
          type="datetime-local"
          value={occurredAt}
        />
      </div>
      <Button
        disabled={recordPayment.isPending || !shiftQuery.data?.shift}
        onClick={handleSubmit}
      >
        {recordPayment.isPending ? "Registrando..." : "Registrar cobro"}
      </Button>
    </div>
  );
}
