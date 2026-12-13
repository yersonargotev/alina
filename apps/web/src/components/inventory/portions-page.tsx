import type { AppRouter } from "@alina/api/routers/index";
import { Button } from "@alina/ui/components/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@alina/ui/components/card";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@alina/ui/components/empty";
import {
  FieldDescription,
  FieldGroup,
  FieldSet,
} from "@alina/ui/components/field";
import { ResponsiveDialog } from "@alina/ui/components/responsive-dialog";
import { CardGridSkeleton } from "@alina/ui/components/skeletons/card-grid-skeleton";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { inferRouterOutputs } from "@trpc/server";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { useTRPC } from "@/utils/trpc";
import { useOperationId } from "@/utils/use-operation-id";

import { ChoiceField, TextField } from "./fields";
import { displayQuantity, formatRecordedAt } from "./stock-detail";

type Conversion =
  inferRouterOutputs<AppRouter>["inventory"]["conversions"][number];
type Policy =
  inferRouterOutputs<AppRouter>["inventory"]["portionPolicies"][number];
type StockItem = inferRouterOutputs<AppRouter>["inventory"]["list"][number];

function expectedYield(policy: Policy | undefined, sourceQuantity: string) {
  if (!policy) {
    return "";
  }
  const source = Number(sourceQuantity);
  const configured = Number(displayQuantity(policy.configuredYield));
  if (!(source > 0 && configured > 0)) {
    return displayQuantity(policy.configuredYield);
  }
  return String(source * configured);
}

function ConversionCard({
  conversion,
  isAdmin,
  onOpen,
}: {
  conversion: Conversion;
  isAdmin: boolean;
  onOpen: (conversion: Conversion) => void;
}) {
  return (
    <article aria-label={conversion.sourceItemName}>
      <Card className="h-full">
        <CardHeader>
          <CardTitle>{conversion.sourceItemName}</CardTitle>
          <CardDescription>
            {conversion.outputItemName} · Identidad{" "}
            {conversion.compatibilityIdentity}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-1 text-sm">
          <p>
            Entero convertido: {displayQuantity(conversion.sourceQuantity)}
            {conversion.sourceLotLabel
              ? ` · Lote ${conversion.sourceLotLabel}`
              : ""}
          </p>
          <p>Porciones obtenidas: {displayQuantity(conversion.actualYield)}</p>
          <p>
            Porciones restantes:{" "}
            {displayQuantity(conversion.remainingOutputQuantity)}
          </p>
          {conversion.configuredYield ? (
            <p>
              Rendimiento configurado:{" "}
              {displayQuantity(conversion.configuredYield)} por unidad
            </p>
          ) : null}
          {isAdmin && conversion.valuationStatus === "incomplete" ? (
            <p>Valoración incompleta</p>
          ) : null}
          {isAdmin && conversion.consumedValue ? (
            <p>
              Valor transferido: {displayQuantity(conversion.consumedValue)}{" "}
              centavos USD
            </p>
          ) : null}
          {isAdmin &&
          conversion.lossValue &&
          conversion.lossValue !== "0.0000000000" ? (
            <p>
              Pérdida registrada: {displayQuantity(conversion.lossValue)}{" "}
              centavos USD
            </p>
          ) : null}
          <p>Registrada: {formatRecordedAt(conversion.recordedAt).local}</p>
        </CardContent>
        <CardFooter>
          <Button
            onClick={() => onOpen(conversion)}
            size="sm"
            variant="outline"
          >
            Ver conversión
          </Button>
        </CardFooter>
      </Card>
    </article>
  );
}

function ConversionDetail({
  conversion,
  isAdmin,
}: {
  conversion: Conversion;
  isAdmin: boolean;
}) {
  return (
    <div className="flex flex-col gap-4 text-sm">
      <p>
        El entero ya no está disponible. Quedan{" "}
        {displayQuantity(conversion.remainingOutputQuantity)} porciones de{" "}
        {conversion.outputItemName}.
      </p>
      <p>Identidad conservada: {conversion.compatibilityIdentity}.</p>
      <div>
        <h2 className="font-semibold">Porciones recibidas</h2>
        {conversion.outputs.length === 0 ? (
          <p>
            No se obtuvieron porciones. La pérdida de material queda en el
            historial.
          </p>
        ) : (
          <ul className="mt-2 flex flex-col gap-2">
            {conversion.outputs.map((output) => (
              <li key={`${output.lotId ?? output.itemId}-${output.quantity}`}>
                {displayQuantity(output.quantity)}
                {output.lotLabel ? ` · Lote ${output.lotLabel}` : ""}
                {output.receivedDate ? ` · origen ${output.receivedDate}` : ""}
                {output.expiryDate ? ` · vence ${output.expiryDate}` : ""}
                {isAdmin && output.value
                  ? ` · ${displayQuantity(output.value)} centavos USD`
                  : ""}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function ConvertForm({
  itemsById,
  onCancel,
  onSubmit,
  pending,
  policies,
}: {
  itemsById: Map<string, StockItem>;
  onCancel: () => void;
  onSubmit: (input: {
    actualYield: string;
    lossQuantity: string;
    sourceItemId: string;
    sourceLotId: string | null;
    sourceQuantity: string;
  }) => void;
  pending: boolean;
  policies: Policy[];
}) {
  const [sourceItemId, setSourceItemId] = useState(
    policies[0]?.sourceItemId ?? ""
  );
  const [sourceLotId, setSourceLotId] = useState("");
  const [sourceQuantity, setSourceQuantity] = useState("1");
  const selectedPolicy = policies.find(
    (row) => row.sourceItemId === sourceItemId
  );
  const [actualYield, setActualYield] = useState(
    expectedYield(selectedPolicy, "1")
  );
  const [lossQuantity, setLossQuantity] = useState("0");
  const sourceItem = itemsById.get(sourceItemId);
  const trpc = useTRPC();
  const sourceDetail = useQuery(
    trpc.inventory.detail.queryOptions(
      { id: sourceItemId },
      { enabled: Boolean(sourceItemId) }
    )
  );
  const lots = sourceDetail.data?.lots ?? [];
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit({
          actualYield,
          lossQuantity,
          sourceItemId,
          sourceLotId: sourceItem?.lotTracked ? sourceLotId || null : null,
          sourceQuantity,
        });
      }}
    >
      <FieldSet disabled={pending}>
        <FieldGroup>
          <ChoiceField
            label="Producto entero"
            onChange={(value) => {
              setSourceItemId(value);
              setSourceLotId("");
              const next = policies.find((row) => row.sourceItemId === value);
              setActualYield(expectedYield(next, sourceQuantity));
            }}
            options={policies.map((row) => ({
              label: `${row.sourceItemName} → ${row.outputItemName}`,
              value: row.sourceItemId,
            }))}
            value={sourceItemId}
          />
          {sourceItem?.lotTracked ? (
            <ChoiceField
              label="Lote de origen"
              onChange={setSourceLotId}
              options={lots.map((lot) => ({
                label: `${lot.label} · ${displayQuantity(lot.remainingQuantity)} restantes${
                  lot.expiryDate ? ` · vence ${lot.expiryDate}` : ""
                }`,
                value: lot.id,
              }))}
              value={sourceLotId}
            />
          ) : null}
          <TextField
            label="Cantidad entera a convertir"
            onChange={(value) => {
              setSourceQuantity(value);
              setActualYield(expectedYield(selectedPolicy, value));
            }}
            value={sourceQuantity}
          />
          <TextField
            label="Porciones realmente obtenidas"
            onChange={setActualYield}
            value={actualYield}
          />
          <FieldDescription>
            Puedes confirmar o cambiar el rendimiento configurado. Un corte no
            reinicia el vencimiento del lote de origen.
          </FieldDescription>
          <TextField
            label="Pérdida de porciones (opcional)"
            onChange={setLossQuantity}
            required={false}
            value={lossQuantity}
          />
          <div className="flex flex-wrap gap-2">
            <Button disabled={pending || !sourceItemId} type="submit">
              Convertir en porciones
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

function PolicyForm({
  items,
  onCancel,
  onSubmit,
  pending,
}: {
  items: StockItem[];
  onCancel: () => void;
  onSubmit: (input: {
    configuredYield: string;
    outputItemId: string;
    sourceItemId: string;
  }) => void;
  pending: boolean;
}) {
  const [sourceItemId, setSourceItemId] = useState(items[0]?.id ?? "");
  const [outputItemId, setOutputItemId] = useState(
    items[1]?.id ?? items[0]?.id ?? ""
  );
  const [configuredYield, setConfiguredYield] = useState("8");
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit({ configuredYield, outputItemId, sourceItemId });
      }}
    >
      <FieldSet disabled={pending}>
        <FieldGroup>
          <ChoiceField
            label="Artículo entero"
            onChange={setSourceItemId}
            options={items.map((row) => ({
              label: row.name,
              value: row.id,
            }))}
            value={sourceItemId}
          />
          <ChoiceField
            label="Artículo de porciones"
            onChange={setOutputItemId}
            options={items.map((row) => ({
              label: row.name,
              value: row.id,
            }))}
            value={outputItemId}
          />
          <TextField
            label="Porciones por unidad entera"
            onChange={setConfiguredYield}
            value={configuredYield}
          />
          <FieldDescription>
            El rendimiento se confirma o se cambia en cada conversión. No hay un
            recuento universal de porciones.
          </FieldDescription>
          <div className="flex flex-wrap gap-2">
            <Button disabled={pending || !sourceItemId} type="submit">
              Guardar rendimiento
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

export function PortionsPage({
  userRole,
}: {
  userRole: "admin" | "cocina" | "caja";
}) {
  const isAdmin = userRole === "admin";
  const canConvert = userRole === "admin" || userRole === "cocina";
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const submission = useOperationId();
  const [error, setError] = useState<string | null>(null);
  const [converting, setConverting] = useState(false);
  const [configuring, setConfiguring] = useState(false);
  const [selected, setSelected] = useState<Conversion | null>(null);
  const conversions = useQuery(
    trpc.inventory.conversions.queryOptions(undefined, {
      refetchInterval: 5000,
    })
  );
  const policies = useQuery(trpc.inventory.portionPolicies.queryOptions());
  const items = useQuery(trpc.inventory.list.queryOptions({}));
  const itemsById = useMemo(
    () => new Map((items.data ?? []).map((row) => [row.id, row])),
    [items.data]
  );
  const finish = async (message: string) => {
    await queryClient.invalidateQueries({ queryKey: trpc.inventory.pathKey() });
    setConverting(false);
    setConfiguring(false);
    setError(null);
    toast.success(message);
  };
  const onError = (failure: { message: string }) => setError(failure.message);
  const convert = useMutation(
    trpc.inventory.convertToPortions.mutationOptions({
      onError,
      onSuccess: () => finish("Conversión registrada"),
    })
  );
  const policy = useMutation(
    trpc.inventory.setPortionPolicy.mutationOptions({
      onError,
      onSuccess: () => finish("Rendimiento de porciones guardado"),
    })
  );
  const pending = convert.isPending || policy.isPending;
  return (
    <div className="flex flex-col gap-4 p-3 md:p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold">Porciones</h1>
          <p className="text-muted-foreground text-sm">
            Convierte productos enteros en las porciones realmente obtenidas,
            conservando origen, fechas y valor.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {isAdmin ? (
            <Button
              onClick={() => {
                setError(null);
                setConfiguring(true);
              }}
              variant="outline"
            >
              Configurar rendimiento
            </Button>
          ) : null}
          {canConvert ? (
            <Button
              disabled={(policies.data ?? []).length === 0}
              onClick={() => {
                setError(null);
                setConverting(true);
              }}
            >
              Convertir entero
            </Button>
          ) : null}
        </div>
      </div>
      {conversions.isPending ? <CardGridSkeleton cards={4} /> : null}
      {conversions.error ? (
        <p role="alert">
          No se pudieron cargar las conversiones: {conversions.error.message}
        </p>
      ) : null}
      {conversions.data?.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>Sin conversiones</EmptyTitle>
            <EmptyDescription>
              Las porciones obtenidas y la cantidad restante aparecerán aquí.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : null}
      <div className="grid gap-3 lg:grid-cols-2 xl:grid-cols-3">
        {conversions.data?.map((conversion) => (
          <ConversionCard
            conversion={conversion}
            isAdmin={isAdmin}
            key={conversion.id}
            onOpen={setSelected}
          />
        ))}
      </div>
      <ResponsiveDialog
        description="Elige el entero, el lote, la cantidad de origen y las porciones realmente obtenidas."
        onOpenChange={(visible) => {
          if (!(visible || pending)) {
            setConverting(false);
          }
        }}
        open={converting}
        title="Convertir en porciones"
      >
        <div className="max-h-[70dvh] overflow-y-auto p-1">
          {error ? (
            <p className="text-destructive mb-4 text-sm" role="alert">
              {error}
            </p>
          ) : null}
          <ConvertForm
            itemsById={itemsById}
            onCancel={() => setConverting(false)}
            onSubmit={(input) =>
              convert.mutate(
                submission.withId({
                  sourceItemId: input.sourceItemId,
                  sourceLotId: input.sourceLotId,
                  sourceQuantity: input.sourceQuantity,
                  actualYield: input.actualYield,
                  lossQuantity:
                    input.lossQuantity.trim() === "" ||
                    input.lossQuantity === "0"
                      ? undefined
                      : input.lossQuantity,
                })
              )
            }
            pending={pending}
            policies={policies.data ?? []}
          />
        </div>
      </ResponsiveDialog>
      <ResponsiveDialog
        description="Origen, fechas y porciones restantes de esta conversión."
        onOpenChange={(visible) => {
          if (!visible) {
            setSelected(null);
          }
        }}
        open={selected !== null}
        title={selected ? selected.sourceItemName : "Conversión"}
      >
        <div className="max-h-[70dvh] overflow-y-auto p-1">
          {selected ? (
            <ConversionDetail conversion={selected} isAdmin={isAdmin} />
          ) : null}
        </div>
      </ResponsiveDialog>
      <ResponsiveDialog
        description="Define cuántas porciones se esperan por unidad entera. Cada corte confirma o cambia ese rendimiento."
        onOpenChange={(visible) => {
          if (!(visible || pending)) {
            setConfiguring(false);
          }
        }}
        open={configuring}
        title="Configurar rendimiento"
      >
        <div className="max-h-[70dvh] overflow-y-auto p-1">
          {error ? (
            <p className="text-destructive mb-4 text-sm" role="alert">
              {error}
            </p>
          ) : null}
          <PolicyForm
            items={items.data ?? []}
            onCancel={() => setConfiguring(false)}
            onSubmit={(input) =>
              policy.mutate(
                submission.withId({
                  sourceItemId: input.sourceItemId,
                  outputItemId: input.outputItemId,
                  configuredYield: input.configuredYield,
                })
              )
            }
            pending={pending}
          />
        </div>
      </ResponsiveDialog>
    </div>
  );
}
