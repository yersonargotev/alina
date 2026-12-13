import { Button } from "@alina/ui/components/button";
import { Field, FieldGroup, FieldLabel } from "@alina/ui/components/field";
import { Input } from "@alina/ui/components/input";
import { formatPrice } from "@alina/ui/lib/utils";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";

import { useTRPC } from "@/utils/trpc";

import type { ModifierData } from "./modifier-group-card";

export function ModifierPriceEditor({ modifier }: { modifier: ModifierData }) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [price, setPrice] = useState(formatPrice(modifier.priceDelta));
  const [reason, setReason] = useState("");
  const priceChanged = Math.round(Number(price) * 100) !== modifier.priceDelta;
  const update = useMutation(
    trpc.products.updateModifier.mutationOptions({
      onSuccess: async () => {
        await Promise.all([
          queryClient.invalidateQueries({
            queryKey: trpc.products.list.queryKey(),
          }),
          queryClient.invalidateQueries({
            queryKey: trpc.products.priceHistory.queryKey(),
          }),
        ]);
        setEditing(false);
        toast.success("Precio de la opción actualizado");
      },
      onError: (error) => toast.error(`Error: ${error.message}`),
    })
  );

  if (!editing) {
    return (
      <Button
        aria-label={`Editar precio de ${modifier.name}`}
        onClick={() => {
          setPrice(formatPrice(modifier.priceDelta));
          setReason("");
          setEditing(true);
        }}
        size="sm"
        variant="outline"
      >
        Editar precio
      </Button>
    );
  }

  return (
    <form
      className="flex w-full flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        const priceDelta = Math.round(Number(price) * 100);
        if (price.trim() === "" || !Number.isSafeInteger(priceDelta)) {
          toast.error("Ingresa un precio válido");
          return;
        }
        if (priceChanged && !reason.trim()) {
          toast.error("Indica el motivo del cambio de precio");
          return;
        }
        update.mutate({
          id: modifier.id,
          priceDelta,
          reason: reason.trim() || undefined,
        });
      }}
    >
      <FieldGroup>
        <Field data-disabled={update.isPending}>
          <FieldLabel htmlFor={`option-price-${modifier.id}`}>
            Precio extra de {modifier.name} (USD)
          </FieldLabel>
          <Input
            disabled={update.isPending}
            id={`option-price-${modifier.id}`}
            onChange={(event) => setPrice(event.target.value)}
            required
            step="0.01"
            type="number"
            value={price}
          />
        </Field>
        <Field data-disabled={update.isPending}>
          <FieldLabel htmlFor={`option-reason-${modifier.id}`}>
            {priceChanged
              ? "Motivo del cambio de precio"
              : "Motivo del cambio de precio (opcional)"}
          </FieldLabel>
          <Input
            disabled={update.isPending}
            id={`option-reason-${modifier.id}`}
            maxLength={500}
            onChange={(event) => setReason(event.target.value)}
            required={priceChanged}
            value={reason}
          />
        </Field>
      </FieldGroup>
      <div className="flex gap-2">
        <Button disabled={update.isPending} size="sm" type="submit">
          {update.isPending ? "Guardando…" : "Guardar precio"}
        </Button>
        <Button
          disabled={update.isPending}
          onClick={() => setEditing(false)}
          size="sm"
          type="button"
          variant="ghost"
        >
          Cancelar
        </Button>
      </div>
    </form>
  );
}
