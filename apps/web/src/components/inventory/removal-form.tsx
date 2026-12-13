import type { AppRouter } from "@alina/api/routers/index";
import { Button } from "@alina/ui/components/button";
import {
  FieldDescription,
  FieldGroup,
  FieldSet,
} from "@alina/ui/components/field";
import type { inferRouterInputs, inferRouterOutputs } from "@trpc/server";
import { useState } from "react";

import { ChoiceField, TextField } from "./fields";
import { displayQuantity } from "./stock-detail";

type RemovalInput = inferRouterInputs<AppRouter>["inventory"]["remove"];
type StockItem = inferRouterOutputs<AppRouter>["inventory"]["list"][number];

const REASONS = [
  { value: "waste", label: "Desperdicio" },
  { value: "own_consumption", label: "Consumo propio" },
] as const;

export function RemovalForm({
  item,
  pending,
  onSubmit,
  onCancel,
}: {
  item: StockItem;
  pending: boolean;
  onSubmit: (input: RemovalInput) => void;
  onCancel: () => void;
}) {
  // oxlint-disable-next-line react/hook-use-state -- per-mount idempotency key; it never changes, so no setter is needed
  const [operationId] = useState(() => crypto.randomUUID());
  const [lotId, setLotId] = useState(item.lots[0]?.id ?? "");
  const [quantity, setQuantity] = useState("");
  const [reason, setReason] = useState<"waste" | "own_consumption">("waste");
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit({
          operationId,
          itemId: item.id,
          lotId: item.lotTracked ? lotId : null,
          quantity,
          reason,
        });
      }}
    >
      <FieldSet disabled={pending}>
        <FieldGroup>
          <FieldDescription>
            El retiro descuenta la cantidad física una sola vez y conserva el
            motivo, el actor y la fecha. El vencimiento nunca descuenta solo: el
            stock vencido se retira aquí como desperdicio. El consumo propio
            requiere cantidades libres. Si el desperdicio afecta reservas, se
            reasignan o quedan señaladas como faltantes.
          </FieldDescription>
          {item.lotTracked ? (
            <ChoiceField
              label="Lote"
              onChange={setLotId}
              options={item.lots.map((lot) => ({
                value: lot.id,
                label: `${lot.label} · quedan ${displayQuantity(lot.remainingQuantity)} ${item.canonicalUnit}${lot.eligibility === "expired" ? " · vencido" : ""}`,
              }))}
              value={lotId}
            />
          ) : null}
          <TextField
            label={`Cantidad (${item.canonicalUnit})`}
            onChange={setQuantity}
            value={quantity}
          />
          <ChoiceField
            label="Motivo"
            onChange={(value) =>
              setReason(
                value === "own_consumption" ? "own_consumption" : "waste"
              )
            }
            options={REASONS.map((entry) => ({ ...entry }))}
            value={reason}
          />
          <div className="flex flex-wrap gap-2">
            <Button disabled={pending} type="submit">
              Registrar retiro
            </Button>
            <Button
              disabled={pending}
              onClick={onCancel}
              type="button"
              variant="outline"
            >
              Cancelar
            </Button>
          </div>
        </FieldGroup>
      </FieldSet>
    </form>
  );
}
