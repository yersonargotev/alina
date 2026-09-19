import { Button } from "@alina/ui/components/button";
import { Input } from "@alina/ui/components/input";
import { Label } from "@alina/ui/components/label";
import { formatPrice } from "@alina/ui/lib/utils";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { parseCashToCents } from "@/routes/caja/cierre.helpers";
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

interface PreparedEffect {
  actualOutputQuantity: string;
  affectedOutputQuantity: string;
  consumedLoss: boolean;
  lots: Array<{
    eligible: boolean;
    expiryDate: string | null;
    lotId: string | null;
    lotLabel: string | null;
    quantity: string;
  }>;
  orderItemId: string;
  productionStatus: "completed" | "in_progress" | "none";
  productName: string;
  remainingQuantity: number;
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
  preparedEffects: PreparedEffect[];
  shortages: Array<{
    itemName: string;
    shortageQuantity: string;
  }>;
}

type Destination = "another_sale" | "own_consumption" | "waste";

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
  const [retainedAmount, setRetainedAmount] = useState("0");
  const [reason, setReason] = useState("");
  const [allocations, setAllocations] = useState<
    Record<
      string,
      Array<{
        destination: Destination;
        key: string;
        lotId: string;
        quantity: string;
      }>
    >
  >({});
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
      setAllocations((prev) => {
        const next = { ...prev };
        for (const effect of result.quote.preparedEffects) {
          if (effect.affectedOutputQuantity === "0.000000") {
            continue;
          }
          if (next[effect.orderItemId]?.length) {
            continue;
          }
          next[effect.orderItemId] = [
            {
              destination: "another_sale",
              key: `${effect.orderItemId}-inicial`,
              lotId: effect.lots[0]?.lotId ?? "",
              quantity: effect.affectedOutputQuantity,
            },
          ];
        }
        return next;
      });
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
              id={`rev-${line.orderItemId}`}
              inputMode="numeric"
              min={0}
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
                ? "Si reduce lo preparado, cotice y asigne destinos a la salida real."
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
          {quoted.preparedEffects.map((effect) => (
            <div
              className="grid gap-2 rounded-md border px-3 py-2"
              key={effect.orderItemId}
            >
              <p className="font-medium">{effect.productName}</p>
              <p className="text-muted-foreground text-xs">
                {effect.consumedLoss
                  ? "Preparación en curso: los insumos ya consumidos no se recuperan como producto."
                  : `Salida real ${effect.actualOutputQuantity} · A disponer ${effect.affectedOutputQuantity}`}
              </p>
              {effect.affectedOutputQuantity === "0.000000"
                ? null
                : (allocations[effect.orderItemId] ?? []).map((row) => (
                    <div className="grid gap-1.5" key={row.key}>
                      <Label htmlFor={`dest-${row.key}`}>Destino</Label>
                      <select
                        className="h-9 rounded-md border bg-background px-3 text-sm"
                        id={`dest-${row.key}`}
                        onChange={(event) => {
                          const destination = event.target.value as Destination;
                          setAllocations((prev) => ({
                            ...prev,
                            [effect.orderItemId]: (
                              prev[effect.orderItemId] ?? []
                            ).map((entry) =>
                              entry.key === row.key
                                ? { ...entry, destination }
                                : entry
                            ),
                          }));
                        }}
                        value={row.destination}
                      >
                        <option value="another_sale">Otra venta</option>
                        <option value="waste">Desperdicio</option>
                        <option value="own_consumption">Consumo propio</option>
                      </select>
                      <Input
                        inputMode="decimal"
                        onChange={(event) => {
                          const quantity = event.target.value;
                          setAllocations((prev) => ({
                            ...prev,
                            [effect.orderItemId]: (
                              prev[effect.orderItemId] ?? []
                            ).map((entry) =>
                              entry.key === row.key
                                ? { ...entry, quantity }
                                : entry
                            ),
                          }));
                        }}
                        value={row.quantity}
                      />
                      {effect.lots.length > 1 ? (
                        <select
                          className="h-9 rounded-md border bg-background px-3 text-sm"
                          onChange={(event) => {
                            const lotId = event.target.value;
                            setAllocations((prev) => ({
                              ...prev,
                              [effect.orderItemId]: (
                                prev[effect.orderItemId] ?? []
                              ).map((entry) =>
                                entry.key === row.key
                                  ? { ...entry, lotId }
                                  : entry
                              ),
                            }));
                          }}
                          value={row.lotId}
                        >
                          {effect.lots.map((lot) => (
                            <option
                              key={lot.lotId ?? "none"}
                              value={lot.lotId ?? ""}
                            >
                              {lot.lotLabel ?? "Sin lote"}
                              {lot.eligible ? "" : " · no elegible"}
                            </option>
                          ))}
                        </select>
                      ) : null}
                    </div>
                  ))}
            </div>
          ))}
          {quoted.payment.excessAmount > 0 ||
          quoted.payment.retainedAmount > 0 ? (
            <div className="grid gap-1.5">
              <Label htmlFor="encargo-retain">Retener de la cancelación</Label>
              <Input
                id="encargo-retain"
                inputMode="decimal"
                onChange={(event) => setRetainedAmount(event.target.value)}
                value={retainedAmount}
              />
              <p className="text-muted-foreground text-xs">
                El resto del excedente queda para autorización de devolución. No
                se aplica al saldo restante.
              </p>
              <Label htmlFor="encargo-retain-reason">Motivo de retención</Label>
              <Input
                id="encargo-retain-reason"
                onChange={(event) => setReason(event.target.value)}
                value={reason}
              />
            </div>
          ) : null}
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
                  dispositions: Object.entries(allocations).flatMap(
                    ([orderItemId, rows]) => {
                      if (!rows.length) {
                        return [];
                      }
                      return [
                        {
                          orderItemId,
                          allocations: rows.map((row) => ({
                            destination: row.destination,
                            quantity: row.quantity,
                            lotId: row.lotId ? row.lotId : null,
                          })),
                        },
                      ];
                    }
                  ),
                  retainedAmount: parseCashToCents(retainedAmount) ?? 0,
                  reason: reason.trim() ? reason.trim() : undefined,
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
