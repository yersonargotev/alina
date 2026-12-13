import { Button } from "@alina/ui/components/button";
import { ResponsiveDialog } from "@alina/ui/components/responsive-dialog";
import { useState } from "react";

import { TextField } from "@/components/inventory/fields";

import type { KitchenBoardItem } from "./helpers";

function todayInBogota() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Bogota",
  }).format(new Date());
}

export function KitchenReadyDialog({
  item,
  onClose,
  onConfirm,
  pending,
}: {
  item: KitchenBoardItem;
  onClose: () => void;
  onConfirm: (input: {
    lots?: {
      expiryDate: string | null;
      label: string;
      quantity: string;
      receivedDate: string;
    }[];
    outputQuantity: string;
  }) => void;
  pending: boolean;
}) {
  const [outputQuantity, setOutputQuantity] = useState("");
  const [label, setLabel] = useState("Pedido");
  const [receivedDate, setReceivedDate] = useState(todayInBogota);
  const [expiryDate, setExpiryDate] = useState("");
  const needsLots = item.recipeOutput?.lotTracked === true;
  const needsExpiry = item.recipeOutput?.expiryTracked === true;
  const canSubmit =
    outputQuantity.trim().length > 0 &&
    !(needsLots && label.trim().length === 0) &&
    !(needsLots && receivedDate.length === 0) &&
    !(needsExpiry && expiryDate.length === 0);

  return (
    <ResponsiveDialog
      description="La cantidad pedida no implica que el producto exista. Registra solo lo obtenido."
      onOpenChange={(open) => {
        if (!open) {
          onClose();
        }
      }}
      open
      title={`Listo: ${item.product.name}`}
    >
      <form
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          if (!canSubmit) {
            return;
          }
          onConfirm({
            outputQuantity,
            lots: needsLots
              ? [
                  {
                    label,
                    quantity: outputQuantity,
                    receivedDate,
                    expiryDate: needsExpiry ? expiryDate : null,
                  },
                ]
              : [],
          });
        }}
      >
        <TextField
          disabled={pending}
          label="Cantidad obtenida"
          onChange={setOutputQuantity}
          value={outputQuantity}
        />
        {needsLots ? (
          <>
            <TextField
              disabled={pending}
              label="Lote"
              onChange={setLabel}
              value={label}
            />
            <TextField
              disabled={pending}
              label="Fecha de producción"
              onChange={setReceivedDate}
              type="date"
              value={receivedDate}
            />
          </>
        ) : null}
        {needsExpiry ? (
          <TextField
            disabled={pending}
            label="Fecha de vencimiento"
            onChange={setExpiryDate}
            type="date"
            value={expiryDate}
          />
        ) : null}
        <div className="flex gap-2">
          <Button disabled={pending || !canSubmit} type="submit">
            Registrar obtenido
          </Button>
          <Button
            disabled={pending}
            onClick={onClose}
            type="button"
            variant="outline"
          >
            Volver
          </Button>
        </div>
      </form>
    </ResponsiveDialog>
  );
}
