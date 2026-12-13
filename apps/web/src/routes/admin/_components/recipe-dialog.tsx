import { Button } from "@alina/ui/components/button";
import { FieldGroup } from "@alina/ui/components/field";
import { ResponsiveDialog } from "@alina/ui/components/responsive-dialog";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { ChoiceField, TextField } from "@/components/inventory/fields";
import { displayQuantity } from "@/components/inventory/stock-detail";
import { useTRPC } from "@/utils/trpc";
import { useOperationId } from "@/utils/use-operation-id";

const ROLES = [
  { value: "ingredient", label: "Insumo" },
  { value: "packaging", label: "Empaque" },
  { value: "prepared_component", label: "Componente preparado" },
] as const;

const EFFECT_KINDS = [
  { value: "extra", label: "Extra" },
  { value: "remove", label: "Quitar" },
  { value: "substitute", label: "Sustituir" },
] as const;

type Role = (typeof ROLES)[number]["value"];
type EffectKind = (typeof EFFECT_KINDS)[number]["value"];

interface ComponentDraft {
  itemId: string;
  quantity: string;
  role: Role;
}

interface EffectDraft {
  itemId: string;
  kind: EffectKind;
  modifierId: string;
  quantity: string;
  role: Role;
  targetItemId: string;
}

const emptyComponent = (): ComponentDraft => ({
  itemId: "",
  quantity: "1",
  role: "ingredient",
});

const emptyEffect = (): EffectDraft => ({
  modifierId: "",
  kind: "extra",
  targetItemId: "",
  itemId: "",
  quantity: "1",
  role: "ingredient",
});

export function RecipeDialog({
  product,
  onClose,
}: {
  onClose: () => void;
  product: {
    id: string;
    modifierGroups: { modifiers: { id: string; name: string }[] }[];
    name: string;
  };
}) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const submission = useOperationId();
  const [yieldQuantity, setYieldQuantity] = useState("1");
  const [outputItemId, setOutputItemId] = useState("");
  const [components, setComponents] = useState<ComponentDraft[]>([
    emptyComponent(),
  ]);
  const [effects, setEffects] = useState<EffectDraft[]>([]);
  const items = useQuery(trpc.inventory.list.queryOptions({}));
  const recipe = useQuery(
    trpc.inventory.recipe.queryOptions({ productId: product.id })
  );
  useEffect(() => {
    const current = recipe.data;
    if (!current?.revisionId) {
      return;
    }
    // oxlint-disable-next-line react/set-state-in-effect -- loads the published revision into the editable draft when it arrives
    setYieldQuantity(displayQuantity(current.yieldQuantity ?? "1"));
    setOutputItemId(current.outputItemId ?? "");
    setComponents(
      current.components.length
        ? current.components.map((row) => ({
            itemId: row.itemId,
            quantity: displayQuantity(row.quantity),
            role: row.role,
          }))
        : [emptyComponent()]
    );
    setEffects(
      current.optionEffects.map((row) => ({
        modifierId: row.modifierId,
        kind: row.kind,
        targetItemId: row.targetItemId ?? "",
        itemId: row.itemId ?? "",
        quantity: row.quantity ? displayQuantity(row.quantity) : "1",
        role: row.role ?? "ingredient",
      }))
    );
  }, [recipe.data]);
  const publish = useMutation(
    trpc.inventory.publishRecipe.mutationOptions({
      onSuccess: async () => {
        submission.reset();
        await queryClient.invalidateQueries({
          queryKey: trpc.products.pathKey(),
        });
        await queryClient.invalidateQueries({
          queryKey: trpc.inventory.pathKey(),
        });
        toast.success("Receta publicada");
        onClose();
      },
    })
  );
  const modifiers = product.modifierGroups.flatMap((group) => group.modifiers);
  const itemOptions = (items.data ?? []).map((row) => ({
    value: row.id,
    label: `${row.name} (${row.canonicalUnit})`,
  }));
  const payload = {
    productId: product.id,
    yieldQuantity,
    outputItemId,
    components: components.filter((row) => row.itemId),
    optionEffects: effects
      .filter((row) => row.modifierId)
      .map((row) => ({
        modifierId: row.modifierId,
        kind: row.kind,
        targetItemId: row.kind === "extra" ? null : row.targetItemId || null,
        itemId: row.kind === "remove" ? null : row.itemId || null,
        quantity: row.kind === "remove" ? null : row.quantity,
        role: row.kind === "remove" ? null : row.role,
      })),
  };
  const estimate = recipe.data?.estimate;
  return (
    <ResponsiveDialog
      description="Define insumos, efectos de opciones y el rendimiento. Publicar crea una revisión inmutable."
      onOpenChange={(open) => {
        if (!(open || publish.isPending)) {
          onClose();
        }
      }}
      open
      title={`Receta de ${product.name}`}
    >
      <form
        className="flex max-h-[65vh] flex-col gap-4 overflow-y-auto"
        onSubmit={(event) => {
          event.preventDefault();
          publish.mutate({
            ...payload,
            operationId: submission.forPayload(payload),
          });
        }}
      >
        <FieldGroup>
          <ChoiceField
            disabled={publish.isPending}
            label="Artículo producido"
            onChange={setOutputItemId}
            options={itemOptions}
            value={outputItemId}
          />
          <TextField
            disabled={publish.isPending}
            label="Rendimiento (unidades por receta)"
            onChange={setYieldQuantity}
            value={yieldQuantity}
          />
        </FieldGroup>
        <section className="flex flex-col gap-3">
          <h3 className="text-sm font-medium">Insumos y componentes</h3>
          {components.map((component, index) => (
            <FieldGroup key={`component-${component.itemId || index}`}>
              <ChoiceField
                disabled={publish.isPending}
                label="Artículo"
                onChange={(value) =>
                  setComponents((current) =>
                    current.map((row, rowIndex) =>
                      rowIndex === index ? { ...row, itemId: value } : row
                    )
                  )
                }
                options={itemOptions}
                value={component.itemId}
              />
              <TextField
                disabled={publish.isPending}
                label="Cantidad"
                onChange={(value) =>
                  setComponents((current) =>
                    current.map((row, rowIndex) =>
                      rowIndex === index ? { ...row, quantity: value } : row
                    )
                  )
                }
                value={component.quantity}
              />
              <ChoiceField
                disabled={publish.isPending}
                label="Rol"
                onChange={(value) =>
                  setComponents((current) =>
                    current.map((row, rowIndex) =>
                      rowIndex === index ? { ...row, role: value as Role } : row
                    )
                  )
                }
                options={[...ROLES]}
                value={component.role}
              />
            </FieldGroup>
          ))}
          <Button
            onClick={() =>
              setComponents((current) => [...current, emptyComponent()])
            }
            type="button"
            variant="outline"
          >
            Agregar insumo
          </Button>
        </section>
        <section className="flex flex-col gap-3">
          <h3 className="text-sm font-medium">Efectos de opciones</h3>
          {effects.map((effect, index) => (
            <FieldGroup key={`effect-${effect.modifierId || index}`}>
              <ChoiceField
                disabled={publish.isPending}
                label="Opción"
                onChange={(value) =>
                  setEffects((current) =>
                    current.map((row, rowIndex) =>
                      rowIndex === index ? { ...row, modifierId: value } : row
                    )
                  )
                }
                options={modifiers.map((row) => ({
                  value: row.id,
                  label: row.name,
                }))}
                value={effect.modifierId}
              />
              <ChoiceField
                disabled={publish.isPending}
                label="Efecto"
                onChange={(value) =>
                  setEffects((current) =>
                    current.map((row, rowIndex) =>
                      rowIndex === index
                        ? { ...row, kind: value as EffectKind }
                        : row
                    )
                  )
                }
                options={[...EFFECT_KINDS]}
                value={effect.kind}
              />
              {effect.kind === "extra" ? null : (
                <ChoiceField
                  disabled={publish.isPending}
                  label="Insumo a quitar"
                  onChange={(value) =>
                    setEffects((current) =>
                      current.map((row, rowIndex) =>
                        rowIndex === index
                          ? { ...row, targetItemId: value }
                          : row
                      )
                    )
                  }
                  options={itemOptions}
                  value={effect.targetItemId}
                />
              )}
              {effect.kind === "remove" ? null : (
                <>
                  <ChoiceField
                    disabled={publish.isPending}
                    label="Artículo agregado"
                    onChange={(value) =>
                      setEffects((current) =>
                        current.map((row, rowIndex) =>
                          rowIndex === index ? { ...row, itemId: value } : row
                        )
                      )
                    }
                    options={itemOptions}
                    value={effect.itemId}
                  />
                  <TextField
                    disabled={publish.isPending}
                    label="Cantidad"
                    onChange={(value) =>
                      setEffects((current) =>
                        current.map((row, rowIndex) =>
                          rowIndex === index ? { ...row, quantity: value } : row
                        )
                      )
                    }
                    value={effect.quantity}
                  />
                </>
              )}
            </FieldGroup>
          ))}
          <Button
            disabled={modifiers.length === 0}
            onClick={() => setEffects((current) => [...current, emptyEffect()])}
            type="button"
            variant="outline"
          >
            Agregar efecto de opción
          </Button>
        </section>
        {recipe.data?.issues.length ? (
          <ul
            aria-label="Problemas de la receta"
            className="text-destructive flex list-disc flex-col gap-1 pl-5 text-sm"
          >
            {recipe.data.issues.map((issue) => (
              <li key={issue}>{issue}</li>
            ))}
          </ul>
        ) : null}
        {estimate ? (
          <section aria-label="Estimación de materiales" className="text-sm">
            <h3 className="mb-1 font-medium">Estimación de materiales</h3>
            {estimate.status === "incomplete" ? (
              <p>Valoración incompleta</p>
            ) : (
              <>
                <p>
                  Costo de materiales:{" "}
                  {displayQuantity(estimate.materialCost ?? "0")} centavos USD
                </p>
                <p>
                  Margen sobre materiales:{" "}
                  {displayQuantity(estimate.marginOverMaterials ?? "0")}{" "}
                  centavos USD
                </p>
              </>
            )}
            <p className="text-muted-foreground">
              Un cambio de costo no publica el precio de venta.
            </p>
          </section>
        ) : null}
        {publish.error ? <p role="alert">{publish.error.message}</p> : null}
        <Button disabled={publish.isPending} type="submit">
          {publish.isPending ? "Publicando…" : "Publicar receta"}
        </Button>
      </form>
    </ResponsiveDialog>
  );
}
