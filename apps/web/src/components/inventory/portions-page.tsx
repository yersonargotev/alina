import type { AppRouter } from "@alina/api/routers/index";
import { Button } from "@alina/ui/components/button";
import {
  DataList,
  DataListToolbar,
  ToneBadge,
} from "@alina/ui/components/data-list";
import type { DataListColumn } from "@alina/ui/components/data-list";
import {
  FieldDescription,
  FieldGroup,
  FieldSet,
} from "@alina/ui/components/field";
import { Page, PageHeader } from "@alina/ui/components/page";
import { ResponsiveDialog } from "@alina/ui/components/responsive-dialog";
import { CardGridSkeleton } from "@alina/ui/components/skeletons/card-grid-skeleton";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { inferRouterOutputs } from "@trpc/server";
import { Scissors } from "lucide-react";
import type * as React from "react";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { useTRPC } from "@/utils/trpc";
import { useOperationId } from "@/utils/use-operation-id";

import { ChoiceField, TextField } from "./fields";
import { centsToMoney, FactList, matchesSearch } from "./list";
import { displayQuantity, formatRecordedAt } from "./stock-detail";

type Conversion =
  inferRouterOutputs<AppRouter>["inventory"]["conversions"][number];
type Policy =
  inferRouterOutputs<AppRouter>["inventory"]["portionPolicies"][number];
type StockItem = inferRouterOutputs<AppRouter>["inventory"]["list"][number];
type ConversionFilter = "all" | "remaining" | "used";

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

const hasRemaining = (conversion: Conversion) =>
  Number(conversion.remainingOutputQuantity) > 0;

const hasLoss = (conversion: Conversion) =>
  Boolean(conversion.lossValue && conversion.lossValue !== "0.0000000000");

const sourceLabel = (conversion: Conversion) =>
  `${displayQuantity(conversion.sourceQuantity)}${
    conversion.sourceLotLabel ? ` · Lote ${conversion.sourceLotLabel}` : ""
  }`;

function RemainingBadge({ conversion }: { conversion: Conversion }) {
  return hasRemaining(conversion) ? (
    <ToneBadge tone="success">Con porciones</ToneBadge>
  ) : (
    <ToneBadge tone="muted">Agotada</ToneBadge>
  );
}

function ConversionValue({ conversion }: { conversion: Conversion }) {
  if (conversion.valuationStatus === "incomplete") {
    return <span className="whitespace-nowrap">Valoración incompleta</span>;
  }
  return (
    <span className="flex flex-col items-end whitespace-nowrap">
      {conversion.consumedValue ? (
        <span>{centsToMoney(conversion.consumedValue)}</span>
      ) : (
        <span className="text-muted-foreground">—</span>
      )}
      {hasLoss(conversion) ? (
        <span className="text-destructive text-xs">
          Pérdida {centsToMoney(conversion.lossValue ?? "0")}
        </span>
      ) : null}
    </span>
  );
}

const columnsFor = (isAdmin: boolean): DataListColumn<Conversion>[] => [
  {
    key: "source",
    header: "Entero",
    cell: (conversion) => (
      <span className="flex flex-col">
        <span className="font-medium">{conversion.sourceItemName}</span>
        <span className="text-muted-foreground text-xs">
          Identidad {conversion.compatibilityIdentity}
        </span>
      </span>
    ),
  },
  {
    key: "output",
    header: "Porciones de",
    hideBelow: "lg",
    cell: (conversion) => (
      <span className="text-muted-foreground">{conversion.outputItemName}</span>
    ),
  },
  {
    key: "converted",
    header: "Convertido",
    cell: (conversion) => (
      <span className="whitespace-nowrap tabular-nums">
        {sourceLabel(conversion)}
      </span>
    ),
  },
  {
    key: "yield",
    header: "Obtenidas",
    align: "right",
    cell: (conversion) => (
      <span className="whitespace-nowrap">
        {displayQuantity(conversion.actualYield)}
      </span>
    ),
  },
  {
    key: "remaining",
    header: "Restantes",
    align: "right",
    cell: (conversion) => (
      <span className="font-medium whitespace-nowrap">
        {displayQuantity(conversion.remainingOutputQuantity)}
      </span>
    ),
  },
  {
    key: "configured",
    header: "Rendimiento",
    align: "right",
    hideBelow: "xl",
    cell: (conversion) => (
      <span className="text-muted-foreground whitespace-nowrap">
        {conversion.configuredYield
          ? `${displayQuantity(conversion.configuredYield)} por unidad`
          : "—"}
      </span>
    ),
  },
  ...(isAdmin
    ? [
        {
          key: "value",
          header: "Valor",
          align: "right",
          hideBelow: "xl",
          cell: (conversion) => <ConversionValue conversion={conversion} />,
        } satisfies DataListColumn<Conversion>,
      ]
    : []),
  {
    key: "recorded",
    header: "Registrada",
    hideBelow: "lg",
    cell: (conversion) => (
      <span className="text-muted-foreground whitespace-nowrap tabular-nums">
        {formatRecordedAt(conversion.recordedAt).local}
      </span>
    ),
  },
  {
    key: "status",
    header: "Estado",
    cell: (conversion) => <RemainingBadge conversion={conversion} />,
  },
];

function conversionFacts(conversion: Conversion, isAdmin: boolean) {
  return [
    { label: "Entero convertido", value: sourceLabel(conversion) },
    {
      label: "Porciones obtenidas",
      value: displayQuantity(conversion.actualYield),
    },
    {
      label: "Porciones restantes",
      value: displayQuantity(conversion.remainingOutputQuantity),
    },
    ...(conversion.configuredYield
      ? [
          {
            label: "Rendimiento configurado",
            value: `${displayQuantity(conversion.configuredYield)} por unidad`,
          },
        ]
      : []),
    ...(isAdmin && conversion.valuationStatus === "incomplete"
      ? [{ label: "Valoración", value: "Incompleta" }]
      : []),
    ...(isAdmin && conversion.consumedValue
      ? [
          {
            label: "Valor transferido",
            value: centsToMoney(conversion.consumedValue),
          },
        ]
      : []),
    ...(isAdmin && hasLoss(conversion)
      ? [
          {
            label: "Pérdida registrada",
            value: centsToMoney(conversion.lossValue ?? "0"),
          },
        ]
      : []),
    {
      label: "Registrada",
      value: formatRecordedAt(conversion.recordedAt).local,
    },
  ];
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
      <FactList
        facts={conversionFacts(conversion, isAdmin)}
        label="Resumen de la conversión"
      />
      <p>
        El entero ya no está disponible. Quedan{" "}
        {displayQuantity(conversion.remainingOutputQuantity)} porciones de{" "}
        {conversion.outputItemName}.
      </p>
      <p>Identidad conservada: {conversion.compatibilityIdentity}.</p>
      <div>
        <h3 className="font-semibold">Porciones recibidas</h3>
        {conversion.outputs.length === 0 ? (
          <p>
            No se obtuvieron porciones. La pérdida de material queda en el
            historial.
          </p>
        ) : (
          <ul className="mt-2 flex flex-col gap-2">
            {conversion.outputs.map((output) => (
              <li
                className="border-border border-b pb-2 last:border-b-0"
                key={`${output.lotId ?? output.itemId}-${output.quantity}`}
              >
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
  const [filter, setFilter] = useState<ConversionFilter>("all");
  const [query, setQuery] = useState("");
  const columns = useMemo(() => columnsFor(isAdmin), [isAdmin]);
  const searched = useMemo(
    () =>
      (conversions.data ?? []).filter((conversion) =>
        matchesSearch(
          query,
          conversion.sourceItemName,
          conversion.outputItemName
        )
      ),
    [conversions.data, query]
  );
  const remaining = searched.filter(hasRemaining);
  const rows = searched.filter(
    (conversion) =>
      filter === "all" || (filter === "remaining") === hasRemaining(conversion)
  );
  const hasFilters = query.trim().length > 0 || filter !== "all";

  const header = (
    <PageHeader
      actions={
        isAdmin || canConvert ? (
          <>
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
          </>
        ) : null
      }
      description="Convierte productos enteros en las porciones realmente obtenidas, conservando origen, fechas y valor."
      title="Porciones"
    />
  );

  let list: React.ReactNode = null;
  if (conversions.isPending) {
    list = <CardGridSkeleton cards={4} />;
  } else if (conversions.error) {
    list = (
      <p className="text-destructive p-8 text-center text-sm" role="alert">
        No se pudieron cargar las conversiones: {conversions.error.message}
      </p>
    );
  } else {
    list = (
      <DataList
        aria-label="Conversiones a porciones"
        card={(conversion) => ({
          amount: `${displayQuantity(conversion.remainingOutputQuantity)} restantes`,
          badge: <RemainingBadge conversion={conversion} />,
          meta: formatRecordedAt(conversion.recordedAt).local,
          subtitle: `${conversion.outputItemName} · ${sourceLabel(conversion)} → ${displayQuantity(conversion.actualYield)} porciones`,
          title: conversion.sourceItemName,
        })}
        columns={columns}
        empty={
          <div className="text-center">
            <Scissors
              aria-hidden="true"
              className="text-muted-foreground mx-auto mb-3 size-10"
            />
            <p className="text-sm font-medium">
              {hasFilters
                ? "No hay conversiones que coincidan con los filtros"
                : "Sin conversiones"}
            </p>
            <p className="text-muted-foreground mt-1 text-sm">
              {hasFilters
                ? "Prueba con otro filtro o artículo."
                : "Las porciones obtenidas y la cantidad restante aparecerán aquí."}
            </p>
          </div>
        }
        rowAction={{
          cardLabel: "Ver conversión",
          label: "Ver",
          onSelect: setSelected,
        }}
        rowKey={(conversion) => conversion.id}
        rows={rows}
        toolbar={
          <DataListToolbar
            filter={filter}
            filterLabel="Filtrar conversiones"
            filters={[
              { value: "all", label: "Todas", count: searched.length },
              {
                value: "remaining",
                label: "Con porciones",
                count: remaining.length,
                tone: "success",
              },
              {
                value: "used",
                label: "Agotadas",
                count: searched.length - remaining.length,
                tone: "muted",
              },
            ]}
            onFilterChange={(value) => setFilter(value as ConversionFilter)}
            onSearchChange={setQuery}
            search={query}
            searchLabel="Buscar por artículo"
            searchPlaceholder="Entero o porción…"
          />
        }
        total={(conversions.data ?? []).length}
      />
    );
  }

  return (
    <Page>
      {header}
      {list}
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
    </Page>
  );
}
