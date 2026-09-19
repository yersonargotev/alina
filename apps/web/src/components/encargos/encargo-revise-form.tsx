import { Button } from "@alina/ui/components/button";
import { Input } from "@alina/ui/components/input";
import { Label } from "@alina/ui/components/label";
import { formatPrice } from "@alina/ui/lib/utils";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { useTRPC } from "@/utils/trpc";
import { useOperationId } from "@/utils/use-operation-id";
import { money } from "./encargo-copy";

interface AgreementLine {
  options: Array<{ name: string }>;
  orderItemId: string;
  productId: string;
  productName: string;
  quantity: number;
  unitPrice: number;
}

interface QuoteSummary {
  changes: Array<{
    kind: string;
    productName: string;
    quantityAfter: number | null;
    quantityBefore: number | null;
    unitPriceAfter: number | null;
    unitPriceBefore: number | null;
  }>;
  payment: {
    allocatedAmount: number;
    excessAmount: number;
    nextTotal: number;
    previousTotal: number;
    remainingDue: number;
    retainedAmount: number;
  };
  shortages: Array<{
    itemName: string;
    shortageQuantity: string;
  }>;
}

function changeLabel(kind: string) {
  if (kind === "added" || kind === "increased") {
    return "Nueva cantidad";
  }
  if (kind === "reduced" || kind === "cancelled") {
    return "Cancelación parcial";
  }
  if (kind === "replaced") {
    return "Cambio";
  }
  return "Sin cambio";
}

export function EncargoReviseForm({
  encargoId,
  expectedRevisionId,
  lines,
  preparedOrderItemIds,
}: {
  encargoId: string;
  expectedRevisionId: string;
  lines: AgreementLine[];
  preparedOrderItemIds: Set<string>;
}) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const submission = useOperationId();
  const [quantities, setQuantities] = useState<Record<string, number>>(() =>
    Object.fromEntries(lines.map((line) => [line.orderItemId, line.quantity]))
  );
  const [addProductId, setAddProductId] = useState("");
  const [addQuantity, setAddQuantity] = useState("1");
  const [additions, setAdditions] = useState<
    Array<{
      key: string;
      productId: string;
      productName: string;
      quantity: number;
    }>
  >([]);
  const [quoted, setQuoted] = useState<QuoteSummary | null>(null);
  const productsQuery = useQuery(
    trpc.products.list.queryOptions({ onlyAvailable: true })
  );
  const detailKey = trpc.encargos.detail.queryKey({ id: encargoId });
  const listKey = trpc.encargos.list.queryKey();

  const payloadLines = useMemo(() => {
    const next = lines.flatMap((line) => {
      const quantity = quantities[line.orderItemId] ?? line.quantity;
      if (quantity <= 0) {
        return [];
      }
      return [
        {
          orderItemId: line.orderItemId,
          productId: line.productId,
          quantity,
        },
      ];
    });
    return [
      ...next,
      ...additions.map((row) => ({
        productId: row.productId,
        quantity: row.quantity,
      })),
    ];
  }, [additions, lines, quantities]);

  const quoteQuery = useMutation({
    mutationFn: async () =>
      await queryClient.fetchQuery(
        trpc.encargos.quoteRevision.queryOptions({
          encargoId,
          expectedRevisionId,
          lines: payloadLines,
        })
      ),
    onSuccess: (result) => {
      setQuoted(result.quote);
    },
    onError: (error: Error) => {
      toast.error(error.message);
    },
  });

  const revise = useMutation(
    trpc.encargos.revise.mutationOptions({
      onSuccess: async (_result, variables) => {
        submission.reset(variables.operationId);
        setQuoted(null);
        toast.success("Revisión aceptada. El acuerdo anterior se conserva.");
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

  const handleAdd = () => {
    const offering = productsQuery.data?.find((row) => row.id === addProductId);
    const quantity = Number.parseInt(addQuantity, 10);
    if (!(offering && quantity > 0)) {
      toast.error("Elija un producto y una cantidad");
      return;
    }
    setAdditions((prev) => [
      ...prev,
      {
        key: crypto.randomUUID(),
        productId: offering.id,
        productName: offering.name,
        quantity,
      },
    ]);
    setAddProductId("");
    setAddQuantity("1");
    setQuoted(null);
  };

  return (
    <div className="grid gap-3">
      <p className="text-muted-foreground text-sm">
        Las cantidades sin cambio conservan el precio acordado. Las cantidades
        nuevas o modificadas se cotizan de nuevo.
      </p>
      {lines.map((line) => {
        const prepared = preparedOrderItemIds.has(line.orderItemId);
        return (
          <div className="grid gap-1.5" key={line.orderItemId}>
            <Label htmlFor={`rev-${line.orderItemId}`}>
              {line.quantity} × {line.productName}
              {line.options.length
                ? ` · ${line.options.map((option) => option.name).join(", ")}`
                : ""}
              {prepared ? " · preparado" : ""}
            </Label>
            <Input
              disabled={prepared}
              id={`rev-${line.orderItemId}`}
              inputMode="numeric"
              min={prepared ? line.quantity : 0}
              onChange={(event) => {
                const value = Number.parseInt(event.target.value, 10);
                setQuantities((prev) => ({
                  ...prev,
                  [line.orderItemId]: Number.isNaN(value) ? 0 : value,
                }));
                setQuoted(null);
              }}
              type="number"
              value={quantities[line.orderItemId] ?? line.quantity}
            />
            <p className="text-muted-foreground text-xs">
              {prepared
                ? "La preparación real se resuelve en disposición."
                : `0 cancela esta cantidad. Precio acordado $${formatPrice(line.unitPrice)}.`}
            </p>
          </div>
        );
      })}
      <div className="grid gap-1.5">
        <Label htmlFor="encargo-add-product">Agregar producto</Label>
        <select
          className="h-9 rounded-md border bg-background px-3 text-sm"
          id="encargo-add-product"
          onChange={(event) => setAddProductId(event.target.value)}
          value={addProductId}
        >
          <option value="">Seleccione</option>
          {(productsQuery.data ?? []).map((row) => (
            <option key={row.id} value={row.id}>
              {row.name}
            </option>
          ))}
        </select>
        <Label htmlFor="encargo-add-qty">Cantidad a agregar</Label>
        <Input
          id="encargo-add-qty"
          inputMode="numeric"
          min={1}
          onChange={(event) => setAddQuantity(event.target.value)}
          type="number"
          value={addQuantity}
        />
        <Button onClick={handleAdd} type="button" variant="outline">
          Agregar a la cotización
        </Button>
      </div>
      {additions.map((row) => (
        <div className="flex justify-between text-sm" key={row.key}>
          <p>
            {row.quantity} × {row.productName}
          </p>
          <Button
            onClick={() => {
              setAdditions((prev) =>
                prev.filter((item) => item.key !== row.key)
              );
              setQuoted(null);
            }}
            size="sm"
            type="button"
            variant="ghost"
          >
            Quitar
          </Button>
        </div>
      ))}
      <Button
        disabled={quoteQuery.isPending || payloadLines.length === 0}
        onClick={() => quoteQuery.mutate()}
        type="button"
        variant="outline"
      >
        {quoteQuery.isPending ? "Cotizando..." : "Cotizar revisión"}
      </Button>
      {quoted ? (
        <div className="grid gap-2 rounded-md border px-3 py-2 text-sm">
          <p className="font-medium">Antes y después</p>
          {quoted.changes.map((change) => (
            <p
              key={`${change.kind}-${change.productName}-${change.quantityAfter}`}
            >
              {changeLabel(change.kind)}: {change.productName}{" "}
              {change.quantityBefore ?? 0} → {change.quantityAfter ?? 0} · $
              {formatPrice(change.unitPriceBefore ?? 0)} → $
              {formatPrice(change.unitPriceAfter ?? 0)}
            </p>
          ))}
          <p>
            Total {money(quoted.payment.previousTotal)} →{" "}
            {money(quoted.payment.nextTotal)}
          </p>
          <p>Saldo {money(quoted.payment.remainingDue)}</p>
          <p>
            Asignado {money(quoted.payment.allocatedAmount)} · Retenido{" "}
            {money(quoted.payment.retainedAmount)} · Excedente{" "}
            {money(quoted.payment.excessAmount)}
          </p>
          {quoted.shortages.length ? (
            <p>
              Faltantes:{" "}
              {quoted.shortages
                .map((row) => `${row.itemName} ${row.shortageQuantity}`)
                .join(", ")}
            </p>
          ) : (
            <p>Sin faltantes nuevos en la cotización.</p>
          )}
          <Button
            disabled={revise.isPending}
            onClick={() =>
              revise.mutate(
                submission.withId({
                  encargoId,
                  expectedRevisionId,
                  lines: payloadLines,
                })
              )
            }
            type="button"
          >
            {revise.isPending ? "Aceptando..." : "Aceptar revisión"}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
