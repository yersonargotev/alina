import type { AppRouter } from "@alina/api/routers/index";
import { Badge } from "@alina/ui/components/badge";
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

import { CheckField, ChoiceField, TextField } from "./fields";
import { displayQuantity, formatRecordedAt } from "./stock-detail";

type Production =
  inferRouterOutputs<AppRouter>["inventory"]["productions"][number];
type RecipeProduct = inferRouterOutputs<AppRouter>["products"]["list"][number];
type StockItem = inferRouterOutputs<AppRouter>["inventory"]["list"][number];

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

function ProductionCard({
  isAdmin,
  onComplete,
  onOpen,
  production,
}: {
  isAdmin: boolean;
  onComplete: (production: Production) => void;
  onOpen: (production: Production) => void;
  production: Production;
}) {
  return (
    <article aria-label={production.productName}>
      <Card className="h-full">
        <CardHeader>
          <CardTitle>{production.productName}</CardTitle>
          <CardDescription>
            Receta {production.recipeRevisionId.slice(0, 8)} · Identidad{" "}
            {production.compatibilityIdentity}
          </CardDescription>
          <Badge variant="secondary">{statusLabel(production.status)}</Badge>
        </CardHeader>
        <CardContent className="flex flex-col gap-1 text-sm">
          <p>
            Previsto: {displayQuantity(production.theoreticalOutput)}{" "}
            {production.outputItemName}
          </p>
          <p>
            Obtenido:{" "}
            {production.outputQuantity
              ? displayQuantity(production.outputQuantity)
              : "Pendiente"}
          </p>
          {isAdmin && production.valuationStatus === "incomplete" ? (
            <p>Valoración incompleta</p>
          ) : null}
          {isAdmin && production.consumedValue ? (
            <p>
              Valor consumido: {displayQuantity(production.consumedValue)}{" "}
              centavos USD
            </p>
          ) : null}
          {isAdmin && production.outputValue ? (
            <p>
              Valor del producto: {displayQuantity(production.outputValue)}{" "}
              centavos USD
            </p>
          ) : null}
          <p>Registrada: {formatRecordedAt(production.recordedAt).local}</p>
        </CardContent>
        <CardFooter className="flex-wrap gap-2">
          <Button
            onClick={() => onOpen(production)}
            size="sm"
            variant="outline"
          >
            Ver avance
          </Button>
          {production.status === "in_progress" ? (
            <Button onClick={() => onComplete(production)} size="sm">
              Registrar producto
            </Button>
          ) : null}
        </CardFooter>
      </Card>
    </article>
  );
}

function ProductionDetail({
  isAdmin,
  production,
}: {
  isAdmin: boolean;
  production: Production;
}) {
  return (
    <div className="flex flex-col gap-4 text-sm">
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
        <h2 className="font-semibold">Insumos consumidos</h2>
        {production.inputs.length === 0 ? (
          <p>Sin insumos registrados.</p>
        ) : (
          <ul className="mt-2 flex flex-col gap-2">
            {production.inputs.map((input) => (
              <li key={`${input.itemId}-${input.lotId ?? "none"}`}>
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
        <h2 className="font-semibold">Producto obtenido</h2>
        {production.outputs.length === 0 ? (
          <p>
            {production.status === "completed"
              ? "No se obtuvo producto. La pérdida de material queda en el historial."
              : "Todavía no hay producto terminado."}
          </p>
        ) : (
          <ul className="mt-2 flex flex-col gap-2">
            {production.outputs.map((output) => (
              <li key={`${output.lotId ?? output.itemId}-${output.quantity}`}>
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
  return (
    <div className="flex flex-col gap-4 p-3 md:p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold">Producción</h1>
          <p className="text-muted-foreground text-sm">
            Convierte insumos de receta en el producto realmente obtenido.
          </p>
        </div>
        <Button
          disabled={recipeProducts.length === 0}
          onClick={() => {
            setError(null);
            setCreating(true);
          }}
        >
          Registrar producción
        </Button>
      </div>
      {productions.isPending ? <CardGridSkeleton cards={4} /> : null}
      {productions.error ? (
        <p role="alert">
          No se pudo cargar la producción: {productions.error.message}
        </p>
      ) : null}
      {productions.data?.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>Sin producciones</EmptyTitle>
            <EmptyDescription>
              Las preparaciones en curso y el producto obtenido aparecerán aquí.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : null}
      <div className="grid gap-3 lg:grid-cols-2 xl:grid-cols-3">
        {productions.data?.map((production) => (
          <ProductionCard
            isAdmin={isAdmin}
            key={production.id}
            onComplete={(row) => {
              setError(null);
              setCompleting(row);
            }}
            onOpen={setSelected}
            production={production}
          />
        ))}
      </div>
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
                              receivedDate: new Intl.DateTimeFormat("en-CA", {
                                timeZone: "America/Bogota",
                              }).format(new Date()),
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
            <ProductionDetail isAdmin={isAdmin} production={selected} />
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
    </div>
  );
}
