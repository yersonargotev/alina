import type { AppRouter } from "@alina/api/routers/index";
import { businessDate } from "@alina/db/store-time";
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
import { ChefHat } from "lucide-react";
import type * as React from "react";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { useTRPC } from "@/utils/trpc";
import { useOperationId } from "@/utils/use-operation-id";

import { CheckField, ChoiceField, TextField } from "./fields";
import { centsToMoney, FactList, matchesSearch } from "./list";
import { displayQuantity, formatRecordedAt } from "./stock-detail";

type Production =
  inferRouterOutputs<AppRouter>["inventory"]["productions"][number];
type RecipeProduct = inferRouterOutputs<AppRouter>["products"]["list"][number];
type StockItem = inferRouterOutputs<AppRouter>["inventory"]["list"][number];
type ProductionFilter = Production["status"] | "all";

const newLot = () => ({
  key: crypto.randomUUID(),
  expiryDate: "",
  label: "",
  quantity: "",
  receivedDate: "",
});

function statusLabel(status: Production["status"]) {
  if (status === "in_progress") {
    return "En preparación";
  }
  return "Completada";
}

function ProductionStatus({ status }: { status: Production["status"] }) {
  return (
    <ToneBadge tone={status === "in_progress" ? "info" : "success"}>
      {statusLabel(status)}
    </ToneBadge>
  );
}

const outputLabel = (production: Production) =>
  production.outputQuantity
    ? displayQuantity(production.outputQuantity)
    : "Pendiente";

function ProductionValue({ production }: { production: Production }) {
  if (production.valuationStatus === "incomplete") {
    return <span className="whitespace-nowrap">Valoración incompleta</span>;
  }
  return (
    <span className="flex flex-col items-end whitespace-nowrap">
      <span>
        {production.consumedValue
          ? centsToMoney(production.consumedValue)
          : "—"}
      </span>
      {production.outputValue ? (
        <span className="text-muted-foreground text-xs">
          Producto {centsToMoney(production.outputValue)}
        </span>
      ) : null}
    </span>
  );
}

const columnsFor = (isAdmin: boolean): DataListColumn<Production>[] => [
  {
    key: "product",
    header: "Producto",
    cell: (production) => (
      <span className="flex flex-col">
        <span className="font-medium">{production.productName}</span>
        <span className="text-muted-foreground text-xs">
          Receta {production.recipeRevisionId.slice(0, 8)} · Identidad{" "}
          {production.compatibilityIdentity}
        </span>
      </span>
    ),
  },
  {
    key: "output",
    header: "Artículo producido",
    hideBelow: "lg",
    cell: (production) => (
      <span className="text-muted-foreground">{production.outputItemName}</span>
    ),
  },
  {
    key: "expected",
    header: "Previsto",
    align: "right",
    cell: (production) => (
      <span className="whitespace-nowrap">
        {displayQuantity(production.theoreticalOutput)}
      </span>
    ),
  },
  {
    key: "obtained",
    header: "Obtenido",
    align: "right",
    cell: (production) => (
      <span
        className={
          production.outputQuantity
            ? "font-medium whitespace-nowrap"
            : "text-muted-foreground whitespace-nowrap"
        }
      >
        {outputLabel(production)}
      </span>
    ),
  },
  ...(isAdmin
    ? [
        {
          key: "value",
          header: "Valor consumido",
          align: "right",
          hideBelow: "xl",
          cell: (production) => <ProductionValue production={production} />,
        } satisfies DataListColumn<Production>,
      ]
    : []),
  {
    key: "recorded",
    header: "Registrada",
    hideBelow: "lg",
    cell: (production) => (
      <span className="text-muted-foreground whitespace-nowrap tabular-nums">
        {formatRecordedAt(production.recordedAt).local}
      </span>
    ),
  },
  {
    key: "status",
    header: "Estado",
    cell: (production) => <ProductionStatus status={production.status} />,
  },
];

function productionFacts(production: Production, isAdmin: boolean) {
  return [
    {
      label: "Previsto",
      value: `${displayQuantity(production.theoreticalOutput)} ${production.outputItemName}`,
    },
    { label: "Obtenido", value: outputLabel(production) },
    {
      label: "Receta",
      value: production.recipeRevisionId.slice(0, 8),
    },
    { label: "Identidad", value: production.compatibilityIdentity },
    ...(isAdmin && production.valuationStatus === "incomplete"
      ? [{ label: "Valoración", value: "Incompleta" }]
      : []),
    ...(isAdmin && production.consumedValue
      ? [
          {
            label: "Valor consumido",
            value: centsToMoney(production.consumedValue),
          },
        ]
      : []),
    ...(isAdmin && production.outputValue
      ? [
          {
            label: "Valor del producto",
            value: centsToMoney(production.outputValue),
          },
        ]
      : []),
    {
      label: "Registrada",
      value: formatRecordedAt(production.recordedAt).local,
    },
  ];
}

function ProductionDetail({
  isAdmin,
  onComplete,
  production,
}: {
  isAdmin: boolean;
  onComplete: (production: Production) => void;
  production: Production;
}) {
  return (
    <div className="flex flex-col gap-4 text-sm">
      <FactList
        facts={productionFacts(production, isAdmin)}
        label="Resumen de la producción"
      />
      {production.status === "in_progress" ? (
        <Button onClick={() => onComplete(production)}>
          Registrar producto
        </Button>
      ) : null}
      <p>
        Estado: {statusLabel(production.status)}. Artículo producido:{" "}
        {production.outputItemName}.
      </p>
      {production.modifierIds.length > 0 ? (
        <p>Opciones aplicadas: {production.modifierIds.length}</p>
      ) : (
        <p>Configuración por defecto del producto.</p>
      )}
      <div>
        <h3 className="font-semibold">Insumos consumidos</h3>
        {production.inputs.length === 0 ? (
          <p>Sin insumos registrados.</p>
        ) : (
          <ul className="mt-2 flex flex-col gap-2">
            {production.inputs.map((input) => (
              <li
                className="border-border border-b pb-2 last:border-b-0"
                key={`${input.itemId}-${input.lotId ?? "none"}`}
              >
                {input.itemName}: {displayQuantity(input.quantity)}
                {input.lotLabel ? ` · Lote ${input.lotLabel}` : ""}
                {isAdmin && input.value
                  ? ` · ${displayQuantity(input.value)} centavos USD`
                  : ""}
              </li>
            ))}
          </ul>
        )}
      </div>
      <div>
        <h3 className="font-semibold">Producto obtenido</h3>
        {production.outputs.length === 0 ? (
          <p>
            {production.status === "completed"
              ? "No se obtuvo producto. La pérdida de material queda en el historial."
              : "Todavía no hay producto terminado."}
          </p>
        ) : (
          <ul className="mt-2 flex flex-col gap-2">
            {production.outputs.map((output) => (
              <li
                className="border-border border-b pb-2 last:border-b-0"
                key={`${output.lotId ?? output.itemId}-${output.quantity}`}
              >
                {displayQuantity(output.quantity)}
                {output.lotLabel ? ` · Lote ${output.lotLabel}` : ""}
                {output.receivedDate ? ` · ${output.receivedDate}` : ""}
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

function CompleteForm({
  item,
  onCancel,
  onSubmit,
  pending,
  theoreticalOutput,
}: {
  item: StockItem | undefined;
  onCancel: () => void;
  onSubmit: (input: {
    lots: {
      expiryDate: string | null;
      label: string;
      quantity: string;
      receivedDate: string;
    }[];
    outputQuantity: string;
  }) => void;
  pending: boolean;
  theoreticalOutput: string;
}) {
  const [outputQuantity, setOutputQuantity] = useState(
    displayQuantity(theoreticalOutput)
  );
  const [lots, setLots] = useState(() => (item?.lotTracked ? [newLot()] : []));
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit({
          outputQuantity,
          lots: lots.map((lot) => ({
            label: lot.label,
            quantity: lot.quantity,
            receivedDate: lot.receivedDate,
            expiryDate: lot.expiryDate || null,
          })),
        });
      }}
    >
      <FieldSet disabled={pending}>
        <FieldGroup>
          <TextField
            label="Cantidad realmente obtenida"
            onChange={setOutputQuantity}
            value={outputQuantity}
          />
          <FieldDescription>
            Puedes registrar un rendimiento parcial o cero. Cero conserva la
            pérdida de insumos sin volver a descontar existencias.
          </FieldDescription>
          {lots.map((lot, index) => (
            <div className="flex flex-col gap-2" key={lot.key}>
              <TextField
                label={`Lote ${index + 1}`}
                onChange={(value) =>
                  setLots((current) =>
                    current.map((entry) =>
                      entry.key === lot.key ? { ...entry, label: value } : entry
                    )
                  )
                }
                value={lot.label}
              />
              <TextField
                label="Cantidad del lote"
                onChange={(value) =>
                  setLots((current) =>
                    current.map((entry) =>
                      entry.key === lot.key
                        ? { ...entry, quantity: value }
                        : entry
                    )
                  )
                }
                value={lot.quantity}
              />
              <TextField
                label="Fecha de producción"
                onChange={(value) =>
                  setLots((current) =>
                    current.map((entry) =>
                      entry.key === lot.key
                        ? { ...entry, receivedDate: value }
                        : entry
                    )
                  )
                }
                type="date"
                value={lot.receivedDate}
              />
              <TextField
                label="Vencimiento"
                onChange={(value) =>
                  setLots((current) =>
                    current.map((entry) =>
                      entry.key === lot.key
                        ? { ...entry, expiryDate: value }
                        : entry
                    )
                  )
                }
                required={false}
                type="date"
                value={lot.expiryDate}
              />
            </div>
          ))}
          {item?.lotTracked ? (
            <Button
              onClick={() => setLots((current) => [...current, newLot()])}
              type="button"
              variant="outline"
            >
              Agregar lote
            </Button>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Button disabled={pending} type="submit">
              Guardar producto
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

function StartForm({
  onCancel,
  onSubmit,
  pending,
  products,
}: {
  onCancel: () => void;
  onSubmit: (input: {
    completeNow: boolean;
    modifierIds: string[];
    outputQuantity: string;
    productId: string;
    quantity: string;
  }) => void;
  pending: boolean;
  products: RecipeProduct[];
}) {
  const [productId, setProductId] = useState(products[0]?.id ?? "");
  const [quantity, setQuantity] = useState("1");
  const [completeNow, setCompleteNow] = useState(true);
  const [outputQuantity, setOutputQuantity] = useState("1");
  const [modifierIds, setModifierIds] = useState<string[]>([]);
  const selected = products.find((row) => row.id === productId);
  const modifiers =
    selected?.modifierGroups.flatMap((group) => group.modifiers) ?? [];
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit({
          completeNow,
          modifierIds,
          outputQuantity: completeNow ? outputQuantity : quantity,
          productId,
          quantity,
        });
      }}
    >
      <FieldSet disabled={pending}>
        <FieldGroup>
          <ChoiceField
            label="Producto"
            onChange={(value) => {
              setProductId(value);
              setModifierIds([]);
            }}
            options={products.map((row) => ({
              label: row.name,
              value: row.id,
            }))}
            value={productId}
          />
          <TextField
            label="Cantidad prevista"
            onChange={setQuantity}
            value={quantity}
          />
          {modifiers.map((modifier) => (
            <CheckField
              checked={modifierIds.includes(modifier.id)}
              key={modifier.id}
              label={modifier.name}
              onChange={(checked) =>
                setModifierIds((current) =>
                  checked
                    ? [...current, modifier.id]
                    : current.filter((id) => id !== modifier.id)
                )
              }
            />
          ))}
          <CheckField
            checked={completeNow}
            label="Registrar producto obtenido ahora"
            onChange={setCompleteNow}
          />
          {completeNow ? (
            <TextField
              label="Cantidad realmente obtenida"
              onChange={setOutputQuantity}
              value={outputQuantity}
            />
          ) : (
            <FieldDescription>
              La preparación descuenta los insumos y queda en curso hasta que
              registres el producto realmente obtenido.
            </FieldDescription>
          )}
          <div className="flex flex-wrap gap-2">
            <Button disabled={pending || !productId} type="submit">
              {completeNow ? "Registrar producción" : "Comenzar preparación"}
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

export function ProductionPage({ userRole }: { userRole: "admin" | "cocina" }) {
  const isAdmin = userRole === "admin";
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const submission = useOperationId();
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [selected, setSelected] = useState<Production | null>(null);
  const [completing, setCompleting] = useState<Production | null>(null);
  const productions = useQuery(
    trpc.inventory.productions.queryOptions(undefined, {
      refetchInterval: 5000,
    })
  );
  const products = useQuery(
    trpc.products.list.queryOptions({ onlyAvailable: false })
  );
  const items = useQuery(trpc.inventory.list.queryOptions({}));
  const recipeProducts = useMemo(
    () =>
      (products.data ?? []).filter(
        (row) =>
          row.inventoryPolicy === "recipe" && row.recipeStatus === "valid"
      ),
    [products.data]
  );
  const itemsById = useMemo(
    () => new Map((items.data ?? []).map((row) => [row.id, row])),
    [items.data]
  );
  const finish = async () => {
    await queryClient.invalidateQueries({ queryKey: trpc.inventory.pathKey() });
    setCreating(false);
    setCompleting(null);
    setError(null);
    toast.success("Producción actualizada");
  };
  const onError = (failure: { message: string }) => setError(failure.message);
  const start = useMutation(
    trpc.inventory.startProduction.mutationOptions({
      onError,
      onSuccess: finish,
    })
  );
  const complete = useMutation(
    trpc.inventory.completeProduction.mutationOptions({
      onError,
      onSuccess: finish,
    })
  );
  const record = useMutation(
    trpc.inventory.recordCompletedProduction.mutationOptions({
      onError,
      onSuccess: finish,
    })
  );
  const pending = start.isPending || complete.isPending || record.isPending;
  const completingItem = completing
    ? itemsById.get(completing.outputItemId)
    : undefined;
  const startCompleting = (production: Production) => {
    setError(null);
    setCompleting(production);
  };
  const [filter, setFilter] = useState<ProductionFilter>("all");
  const [query, setQuery] = useState("");
  const columns = useMemo(() => columnsFor(isAdmin), [isAdmin]);
  const searched = useMemo(
    () =>
      (productions.data ?? []).filter((production) =>
        matchesSearch(query, production.productName, production.outputItemName)
      ),
    [productions.data, query]
  );
  const inProgress = searched.filter((row) => row.status === "in_progress");
  const rows = searched.filter(
    (production) => filter === "all" || production.status === filter
  );
  const hasFilters = query.trim().length > 0 || filter !== "all";

  const header = (
    <PageHeader
      actions={
        <Button
          disabled={recipeProducts.length === 0}
          onClick={() => {
            setError(null);
            setCreating(true);
          }}
        >
          Registrar producción
        </Button>
      }
      description="Convierte insumos de receta en el producto realmente obtenido."
      title="Producción"
    />
  );

  let list: React.ReactNode = null;
  if (productions.isPending) {
    list = <CardGridSkeleton cards={4} />;
  } else if (productions.error) {
    list = (
      <p className="text-destructive p-8 text-center text-sm" role="alert">
        No se pudo cargar la producción: {productions.error.message}
      </p>
    );
  } else {
    list = (
      <DataList
        aria-label="Producciones"
        card={(production) => ({
          amount: outputLabel(production),
          badge: <ProductionStatus status={production.status} />,
          meta: formatRecordedAt(production.recordedAt).local,
          subtitle: `${production.outputItemName} · previsto ${displayQuantity(production.theoreticalOutput)}`,
          title: production.productName,
        })}
        columns={columns}
        empty={
          <div className="text-center">
            <ChefHat
              aria-hidden="true"
              className="text-muted-foreground mx-auto mb-3 size-10"
            />
            <p className="text-sm font-medium">
              {hasFilters
                ? "No hay producciones que coincidan con los filtros"
                : "Sin producciones"}
            </p>
            <p className="text-muted-foreground mt-1 text-sm">
              {hasFilters
                ? "Prueba con otro estado o producto."
                : "Las preparaciones en curso y el producto obtenido aparecerán aquí."}
            </p>
          </div>
        }
        rowAction={{
          cardLabel: "Ver avance",
          label: "Ver",
          onSelect: setSelected,
        }}
        rowKey={(production) => production.id}
        rows={rows}
        toolbar={
          <DataListToolbar
            filter={filter}
            filterLabel="Filtrar producciones"
            filters={[
              { value: "all", label: "Todas", count: searched.length },
              {
                value: "in_progress",
                label: "En preparación",
                count: inProgress.length,
                tone: "info",
              },
              {
                value: "completed",
                label: "Completadas",
                count: searched.length - inProgress.length,
                tone: "success",
              },
            ]}
            onFilterChange={(value) => setFilter(value as ProductionFilter)}
            onSearchChange={setQuery}
            search={query}
            searchLabel="Buscar por producto"
            searchPlaceholder="Producto o artículo…"
          />
        }
        total={(productions.data ?? []).length}
      />
    );
  }

  return (
    <Page>
      {header}
      {list}
      <ResponsiveDialog
        description="Elige la receta, las opciones y si el producto se obtiene ahora o queda en preparación."
        onOpenChange={(visible) => {
          if (!(visible || pending)) {
            setCreating(false);
          }
        }}
        open={creating}
        title="Registrar producción"
      >
        <div className="max-h-[70dvh] overflow-y-auto p-1">
          {error ? (
            <p className="text-destructive mb-4 text-sm" role="alert">
              {error}
            </p>
          ) : null}
          <StartForm
            onCancel={() => setCreating(false)}
            onSubmit={(input) => {
              const quantity = Number(input.quantity);
              if (input.completeNow) {
                const selectedProduct = recipeProducts.find(
                  (row) => row.id === input.productId
                );
                const outputItem = selectedProduct?.recipe?.outputItemId
                  ? itemsById.get(selectedProduct.recipe.outputItemId)
                  : undefined;
                record.mutate(
                  submission.withId({
                    productId: input.productId,
                    quantity,
                    modifierIds: input.modifierIds,
                    recipeRevisionId:
                      selectedProduct?.recipe?.revisionId ?? undefined,
                    outputQuantity: input.outputQuantity,
                    lots:
                      outputItem?.lotTracked && Number(input.outputQuantity) > 0
                        ? [
                            {
                              label: "Producción",
                              quantity: input.outputQuantity,
                              receivedDate: businessDate(),
                              expiryDate: null,
                            },
                          ]
                        : [],
                  })
                );
                return;
              }
              start.mutate(
                submission.withId({
                  productId: input.productId,
                  quantity,
                  modifierIds: input.modifierIds,
                })
              );
            }}
            pending={pending}
            products={recipeProducts}
          />
        </div>
      </ResponsiveDialog>
      <ResponsiveDialog
        description="Insumos consumidos, avance y producto obtenido."
        onOpenChange={(visible) => {
          if (!visible) {
            setSelected(null);
          }
        }}
        open={selected !== null}
        title={selected ? selected.productName : "Producción"}
      >
        <div className="max-h-[70dvh] overflow-y-auto p-1">
          {selected ? (
            <ProductionDetail
              isAdmin={isAdmin}
              onComplete={(row) => {
                setSelected(null);
                startCompleting(row);
              }}
              production={selected}
            />
          ) : null}
        </div>
      </ResponsiveDialog>
      <ResponsiveDialog
        description="Registra solo la cantidad realmente obtenida. Los insumos ya descontados no se vuelven a consumir."
        onOpenChange={(visible) => {
          if (!(visible || pending)) {
            setCompleting(null);
          }
        }}
        open={completing !== null}
        title="Registrar producto obtenido"
      >
        <div className="max-h-[70dvh] overflow-y-auto p-1">
          {error ? (
            <p className="text-destructive mb-4 text-sm" role="alert">
              {error}
            </p>
          ) : null}
          {completing ? (
            <CompleteForm
              item={completingItem}
              onCancel={() => setCompleting(null)}
              onSubmit={(input) =>
                complete.mutate(
                  submission.withId({
                    productionId: completing.id,
                    outputQuantity: input.outputQuantity,
                    lots: completingItem?.lotTracked ? input.lots : [],
                  })
                )
              }
              pending={pending}
              theoreticalOutput={completing.theoreticalOutput}
            />
          ) : null}
        </div>
      </ResponsiveDialog>
    </Page>
  );
}
