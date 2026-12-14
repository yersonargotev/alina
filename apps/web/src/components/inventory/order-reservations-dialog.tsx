import type { AppRouter } from "@alina/api/routers/index";
import { Button } from "@alina/ui/components/button";
import { ToneBadge } from "@alina/ui/components/data-list";
import { FieldGroup } from "@alina/ui/components/field";
import type { OrderData } from "@alina/ui/components/pos/order-card";
import { ResponsiveDialog } from "@alina/ui/components/responsive-dialog";
import type { Tone } from "@alina/ui/lib/tone";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { inferRouterOutputs } from "@trpc/server";
import { useState } from "react";

import { useTRPC } from "@/utils/trpc";
import { useOperationId } from "@/utils/use-operation-id";

import { ChoiceField, TextField } from "./fields";
import { displayQuantity } from "./stock-detail";

type Reservation =
  inferRouterOutputs<AppRouter>["inventory"]["orderCommitments"][number];
const RESOLUTION_LABELS: Record<string, string> = {
  "Customer handover": "Entrega al cliente",
  "Eligibility or physical balance changed":
    "Cambio de elegibilidad o existencias",
  "Reassignment after eligibility or physical balance changed":
    "Reasignación por cambio de elegibilidad o existencias",
  "Order line removed": "Línea retirada del pedido",
  "Order cancelled": "Pedido cancelado",
  "Inicio de preparación": "Inicio de preparación",
};
const STATUS_LABELS = {
  active: "Reservado",
  released: "Liberado",
  consumed: "Entregado",
  shortage: "Faltante",
};
const STATUS_TONES: Record<keyof typeof STATUS_LABELS, Tone> = {
  active: "info",
  released: "muted",
  consumed: "brand",
  shortage: "destructive",
};
const DESTINATIONS = [
  { value: "another_sale", label: "Otro venta" },
  { value: "waste", label: "Merma" },
  { value: "own_consumption", label: "Consumo propio" },
] as const;

function SubstituteLot({
  reservation,
  onDone,
}: {
  reservation: Reservation;
  onDone: () => void;
}) {
  const trpc = useTRPC();
  const submission = useOperationId();
  const [lotId, setLotId] = useState("");
  const [reason, setReason] = useState("");
  const item = useQuery(
    trpc.inventory.detail.queryOptions(
      { id: reservation.itemId },
      { refetchInterval: 5000 }
    )
  );
  const substitute = useMutation(
    trpc.inventory.substituteReservation.mutationOptions({ onSuccess: onDone })
  );
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        const input = { reservationId: reservation.id, lotId, reason };
        substitute.mutate({
          ...input,
          operationId: submission.forPayload(input),
        });
      }}
    >
      <FieldGroup>
        <ChoiceField
          disabled={substitute.isPending}
          label="Lote utilizado"
          onChange={setLotId}
          options={(item.data?.lots ?? [])
            .filter((lot) => lot.eligibility === "eligible")
            .map((lot) => ({
              value: lot.id,
              label: `${lot.label} · vence ${lot.expiryDate ?? "sin fecha"}`,
            }))}
          value={lotId}
        />
        <TextField
          disabled={substitute.isPending}
          label="Motivo de sustitución"
          onChange={setReason}
          value={reason}
        />
        {item.error || substitute.error ? (
          <p role="alert">{item.error?.message ?? substitute.error?.message}</p>
        ) : null}
        <Button
          disabled={!(lotId && reason.trim()) || substitute.isPending}
          type="submit"
        >
          Registrar sustitución
        </Button>
        <Button
          disabled={substitute.isPending}
          onClick={onDone}
          type="button"
          variant="outline"
        >
          Volver a reservas
        </Button>
      </FieldGroup>
    </form>
  );
}

export function OrderReservationsDialog({
  order,
  onClose,
}: {
  order: OrderData;
  onClose: () => void;
}) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const [selected, setSelected] = useState<Reservation | null>(null);
  const [destination, setDestination] = useState("");
  const reservations = useQuery(
    trpc.inventory.orderCommitments.queryOptions(
      { orderId: order.id },
      { refetchInterval: 5000 }
    )
  );
  const finish = async () => {
    setSelected(null);
    await queryClient.invalidateQueries({ queryKey: trpc.inventory.pathKey() });
    await queryClient.invalidateQueries({ queryKey: trpc.products.pathKey() });
  };
  const cancel = useMutation(
    trpc.orders.cancel.mutationOptions({
      onSuccess: async () => {
        await finish();
        await queryClient.invalidateQueries({
          queryKey: trpc.orders.pathKey(),
        });
        onClose();
      },
    })
  );
  const hasUnused = reservations.data?.some(
    (entry) => entry.status === "active" || entry.status === "shortage"
  );
  const readyItems = order.items.filter(
    (item) => item.preparationStatus === "ready"
  );
  const preparedDisposition = readyItems.map((item) => {
    const rows = (reservations.data ?? []).filter(
      (entry) => entry.orderItemId === item.id && entry.status === "active"
    );
    if (rows.length === 0) {
      return {
        orderItemId: item.id,
        allocations: [
          {
            destination: destination as
              | "another_sale"
              | "waste"
              | "own_consumption",
            lotId: null,
            quantity: String(item.quantity),
          },
        ],
      };
    }
    return {
      orderItemId: item.id,
      allocations: rows.map((entry) => ({
        destination: destination as
          | "another_sale"
          | "waste"
          | "own_consumption",
        lotId: entry.lotId,
        quantity: entry.quantity,
      })),
    };
  });
  const canCancelPrepared = readyItems.length === 0 || destination.length > 0;
  return (
    <ResponsiveDialog
      description="Las reservas protegen existencias; la entrega registra la salida física. Si un lote vence, se comprobará otro al entregar."
      onOpenChange={(open) => {
        if (!open) {
          onClose();
        }
      }}
      open
      title="Reservas y lotes del pedido"
    >
      <div className="flex max-h-[65vh] flex-col gap-4 overflow-y-auto">
        {selected ? (
          <SubstituteLot
            key={selected.id}
            onDone={finish}
            reservation={selected}
          />
        ) : (
          <>
            {reservations.isPending ? (
              <output className="block">Cargando reservas…</output>
            ) : null}
            {reservations.error || cancel.error ? (
              <p role="alert">
                {reservations.error?.message ?? cancel.error?.message}
              </p>
            ) : null}
            {reservations.data?.length === 0 ? (
              <p>Este pedido no tiene reservas de inventario compartido.</p>
            ) : null}
            <ul className="flex flex-col gap-4">
              {reservations.data?.map((entry) => (
                <li
                  className="border-border flex flex-col gap-2 border-b pb-3 text-sm last:border-b-0"
                  key={entry.id}
                >
                  <strong>
                    {order.items.find((item) => item.id === entry.orderItemId)
                      ?.product.name ?? "Línea retirada"}
                  </strong>
                  <span>
                    {displayQuantity(entry.quantity)} ·{" "}
                    {entry.lotLabel ?? "Sin lote"}
                  </span>
                  {entry.resolutionReason ? (
                    <span>
                      Motivo:{" "}
                      {RESOLUTION_LABELS[entry.resolutionReason] ??
                        entry.resolutionReason}
                    </span>
                  ) : null}
                  {entry.resolvedAt ? (
                    <time dateTime={new Date(entry.resolvedAt).toISOString()}>
                      {new Date(entry.resolvedAt).toLocaleString("es-CO")}
                    </time>
                  ) : null}
                  {entry.expiryDate ? (
                    <span>Vencimiento: {entry.expiryDate}</span>
                  ) : null}
                  <ToneBadge
                    className="self-start"
                    tone={STATUS_TONES[entry.status]}
                  >
                    {STATUS_LABELS[entry.status]}
                  </ToneBadge>
                  {entry.lotId &&
                  (entry.status === "active" || entry.status === "shortage") ? (
                    <Button
                      className="self-start"
                      onClick={() => setSelected(entry)}
                      variant="outline"
                    >
                      Cambiar lote
                    </Button>
                  ) : null}
                </li>
              ))}
            </ul>
            {readyItems.length > 0 ? (
              <ChoiceField
                disabled={cancel.isPending}
                label="Destino del producto preparado"
                onChange={setDestination}
                options={[...DESTINATIONS]}
                value={destination}
              />
            ) : null}
            {hasUnused || readyItems.length > 0 ? (
              <Button
                disabled={cancel.isPending || !canCancelPrepared}
                onClick={() =>
                  cancel.mutate({
                    orderId: order.id,
                    preparedDisposition:
                      readyItems.length > 0 ? preparedDisposition : undefined,
                  })
                }
                variant="destructive"
              >
                Cancelar pedido y liberar reservas
              </Button>
            ) : null}
          </>
        )}
      </div>
    </ResponsiveDialog>
  );
}
