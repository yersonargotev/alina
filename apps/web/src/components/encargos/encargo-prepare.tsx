import type { AppRouter } from "@alina/api/routers/index";
import { Button } from "@alina/ui/components/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@alina/ui/components/card";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { inferRouterOutputs } from "@trpc/server";
import { useState } from "react";
import { toast } from "sonner";

import { TextField } from "@/components/inventory/fields";
import { useTRPC } from "@/utils/trpc";
import { useOperationId } from "@/utils/use-operation-id";

type Encargo = inferRouterOutputs<AppRouter>["encargos"]["detail"];

function errorMessage(error: unknown) {
  if (error && typeof error === "object" && "message" in error) {
    return String(error.message);
  }
  return "No se pudo completar la operación";
}

export function EncargoPreparePanel({ encargoId }: { encargoId: string }) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const operations = useOperationId();
  const [plannedDate, setPlannedDate] = useState("");
  const [outputQuantity, setOutputQuantity] = useState("1");
  const detailQuery = useQuery(
    trpc.encargos.detail.queryOptions({ id: encargoId })
  );
  const encargo = detailQuery.data;

  const invalidate = async () => {
    await queryClient.invalidateQueries({
      queryKey: trpc.encargos.detail.queryKey({ id: encargoId }),
    });
    await queryClient.invalidateQueries({
      queryKey: trpc.encargos.list.queryKey(),
    });
  };

  const schedule = useMutation(
    trpc.encargos.schedule.mutationOptions({
      onSuccess: async () => {
        operations.reset();
        await invalidate();
        toast.success("Preparación programada");
      },
      onError: (error) => toast.error(errorMessage(error)),
    })
  );
  const revalidate = useMutation(
    trpc.encargos.revalidate.mutationOptions({
      onSuccess: async () => {
        operations.reset();
        await invalidate();
        toast.success("Reservas revalidadas");
      },
      onError: (error) => toast.error(errorMessage(error)),
    })
  );
  const start = useMutation(
    trpc.encargos.startPreparation.mutationOptions({
      onSuccess: async () => {
        operations.reset();
        await invalidate();
        toast.success("Preparación iniciada");
      },
      onError: (error) => toast.error(errorMessage(error)),
    })
  );
  const complete = useMutation(
    trpc.encargos.completePreparation.mutationOptions({
      onSuccess: async () => {
        operations.reset();
        await invalidate();
        toast.success("Producto registrado");
      },
      onError: (error) => toast.error(errorMessage(error)),
    })
  );

  if (
    !encargo ||
    encargo.cancellation.status === "cancelled" ||
    encargo.handover.status === "completed"
  ) {
    return null;
  }

  const recipeLines = encargo.agreement.lines.filter(
    (line) => line.recipeRevisionId
  );
  const productionByLine = new Map(
    encargo.productions.map((row) => [row.orderItemId, row])
  );

  return (
    <Card>
      <CardHeader>
        <CardTitle>Programación de cocina</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-3">
        {encargo.preparation.status === "pending" ? (
          <>
            <TextField
              label="Fecha prevista de preparación"
              onChange={setPlannedDate}
              required={false}
              type="date"
              value={plannedDate}
            />
            <Button
              onClick={() =>
                schedule.mutate(
                  operations.withId({
                    encargoId,
                    plannedPreparationDate: plannedDate || undefined,
                  })
                )
              }
            >
              Programar preparación
            </Button>
          </>
        ) : (
          <div className="grid gap-3">
            <p className="text-muted-foreground text-sm">
              Fecha prevista:{" "}
              {encargo.preparation.plannedPreparationDate ??
                encargo.fulfillmentDate}
              {encargo.preparation.covered
                ? ". Existencias cubiertas."
                : ". Hay cantidades sin asignar."}
            </p>
            <Button
              onClick={() =>
                revalidate.mutate(operations.withId({ encargoId }))
              }
              variant="outline"
            >
              Revalidar lotes
            </Button>
            {recipeLines.map((line) => (
              <RecipeLineActions
                complete={complete}
                encargo={encargo}
                encargoId={encargoId}
                key={line.orderItemId}
                line={line}
                operations={operations}
                outputQuantity={outputQuantity}
                production={productionByLine.get(line.orderItemId)}
                setOutputQuantity={setOutputQuantity}
                start={start}
              />
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function RecipeLineActions({
  complete,
  encargo,
  encargoId,
  line,
  operations,
  outputQuantity,
  production,
  setOutputQuantity,
  start,
}: {
  complete: {
    isPending: boolean;
    mutate: (input: {
      encargoId: string;
      operationId: string;
      orderItemId: string;
      outputQuantity: string;
    }) => void;
  };
  encargo: Encargo;
  encargoId: string;
  line: Encargo["agreement"]["lines"][number];
  operations: ReturnType<typeof useOperationId>;
  outputQuantity: string;
  production?: Encargo["productions"][number];
  setOutputQuantity: (value: string) => void;
  start: {
    isPending: boolean;
    mutate: (input: {
      encargoId: string;
      operationId: string;
      orderItemId: string;
    }) => void;
  };
}) {
  const lineShortage = encargo.reservations.some(
    (row) => row.orderItemId === line.orderItemId && row.status === "shortage"
  );
  const blocked = lineShortage && !production;
  if (production?.status === "completed") {
    return (
      <p className="text-sm">
        {line.productName}: producto asignado al encargo.
      </p>
    );
  }
  if (production?.status === "in_progress") {
    return (
      <div className="grid gap-2">
        <TextField
          label={`Cantidad obtenida de ${line.productName}`}
          onChange={setOutputQuantity}
          value={outputQuantity}
        />
        <Button
          disabled={complete.isPending || blocked}
          onClick={() =>
            complete.mutate(
              operations.withId({
                encargoId,
                orderItemId: line.orderItemId,
                outputQuantity,
              })
            )
          }
        >
          Registrar producto
        </Button>
      </div>
    );
  }
  return (
    <Button
      disabled={start.isPending || blocked}
      onClick={() =>
        start.mutate(
          operations.withId({
            encargoId,
            orderItemId: line.orderItemId,
          })
        )
      }
      variant="secondary"
    >
      {blocked
        ? `Faltan insumos para ${line.productName}`
        : `Iniciar ${line.productName}`}
    </Button>
  );
}
