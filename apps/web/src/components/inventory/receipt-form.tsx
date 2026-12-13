import type { AppRouter } from "@alina/api/routers/index";
import { Button } from "@alina/ui/components/button";
import {
  FieldDescription,
  FieldGroup,
  FieldLegend,
  FieldSet,
} from "@alina/ui/components/field";
import type { inferRouterInputs } from "@trpc/server";
import { useState } from "react";

import { CheckField, ChoiceField, TextField } from "./fields";
import type { ItemConfiguration } from "./item-form";

type ReceiptInput = inferRouterInputs<AppRouter>["inventory"]["receive"];

const newLot = () => ({
  key: crypto.randomUUID(),
  label: "",
  quantity: "",
  receivedDate: "",
  expiryDate: "",
});

export function ReceiptForm({
  item,
  pending,
  onSubmit,
  onCancel,
}: {
  item: ItemConfiguration & { id: string };
  pending: boolean;
  onSubmit: (input: ReceiptInput) => void;
  onCancel: () => void;
}) {
  // oxlint-disable-next-line react/hook-use-state -- per-mount idempotency key; it never changes, so no setter is needed
  const [operationId] = useState(() => crypto.randomUUID());
  const [purchaseUnit, setPurchaseUnit] = useState(
    item.purchaseUnits[0]?.name ?? ""
  );
  const [quantity, setQuantity] = useState("");
  const [source, setSource] = useState("");
  const [costKnown, setCostKnown] = useState(false);
  const [totalCost, setTotalCost] = useState("");
  const [lots, setLots] = useState(() =>
    item.lotTracked || item.expiryTracked ? [newLot()] : []
  );
  const factor = item.purchaseUnits.find(
    (unit) => unit.name === purchaseUnit
  )?.factor;
  const updateLot = (
    key: string,
    field: "label" | "quantity" | "receivedDate" | "expiryDate",
    value: string
  ) =>
    setLots((current) =>
      current.map((lot) => (lot.key === key ? { ...lot, [field]: value } : lot))
    );
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit({
          operationId,
          itemId: item.id,
          purchaseUnit,
          quantity,
          source,
          totalCost: costKnown ? totalCost : null,
          lots: lots.map(
            ({ label, quantity: lotQuantity, receivedDate, expiryDate }) => ({
              label,
              quantity: lotQuantity,
              receivedDate,
              expiryDate: expiryDate || null,
            })
          ),
        });
      }}
    >
      <FieldSet disabled={pending}>
        <FieldGroup>
          <ChoiceField
            label="Unidad del proveedor"
            onChange={setPurchaseUnit}
            options={item.purchaseUnits.map((unit) => ({
              value: unit.name,
              label: unit.name,
            }))}
            value={purchaseUnit}
          />
          <FieldDescription>
            1 {purchaseUnit} = {factor} {item.canonicalUnit}. Usa punto decimal;
            se conserva la cantidad ingresada.
          </FieldDescription>
          <TextField
            label="Cantidad recibida"
            onChange={setQuantity}
            value={quantity}
          />
          <TextField
            label="Proveedor o referencia"
            onChange={setSource}
            value={source}
          />
          <CheckField
            checked={costKnown}
            label="Costo total conocido"
            onChange={setCostKnown}
          />
          {costKnown ? (
            <TextField
              label="Costo total (centavos USD)"
              onChange={setTotalCost}
              value={totalCost}
            />
          ) : (
            <FieldDescription>
              Costo incompleto: esta recepción no tiene un costo conocido. No se
              calculará un promedio completo del stock que la incluya.
            </FieldDescription>
          )}
          {lots.length > 0 ? (
            <FieldSet>
              <FieldLegend>Lotes recibidos</FieldLegend>
              <FieldDescription>
                La fecha de vencimiento es el último día disponible en Bogotá
                (America/Bogota); el lote vence al comenzar el día siguiente.
              </FieldDescription>
              <FieldDescription>
                Reparte el total convertido entre los lotes en{" "}
                {item.canonicalUnit}. La suma debe coincidir con la recepción.
                Un vencimiento sin registrar se conserva como desconocido y no
                habilita stock que lo requiera.
              </FieldDescription>
              <FieldGroup>
                {lots.map((lot, index) => (
                  <FieldSet key={lot.key}>
                    <FieldLegend>Lote {index + 1}</FieldLegend>
                    <FieldGroup>
                      <TextField
                        label={`Identificación del lote ${index + 1}`}
                        onChange={(value) => updateLot(lot.key, "label", value)}
                        value={lot.label}
                      />
                      <TextField
                        label={`Cantidad del lote ${index + 1} (${item.canonicalUnit})`}
                        onChange={(value) =>
                          updateLot(lot.key, "quantity", value)
                        }
                        value={lot.quantity}
                      />
                      <TextField
                        label={`Fecha de recepción del lote ${index + 1}`}
                        onChange={(value) =>
                          updateLot(lot.key, "receivedDate", value)
                        }
                        type="date"
                        value={lot.receivedDate}
                      />
                      {item.expiryTracked ? (
                        <TextField
                          label={`Vencimiento del lote ${index + 1}`}
                          onChange={(value) =>
                            updateLot(lot.key, "expiryDate", value)
                          }
                          required={false}
                          type="date"
                          value={lot.expiryDate}
                        />
                      ) : null}
                      {lots.length > 1 ? (
                        <Button
                          onClick={() =>
                            setLots((current) =>
                              current.filter((entry) => entry.key !== lot.key)
                            )
                          }
                          type="button"
                          variant="outline"
                        >
                          Quitar lote {index + 1}
                        </Button>
                      ) : null}
                    </FieldGroup>
                  </FieldSet>
                ))}
                <Button
                  onClick={() => setLots((current) => [...current, newLot()])}
                  type="button"
                  variant="outline"
                >
                  Añadir lote
                </Button>
              </FieldGroup>
            </FieldSet>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Button disabled={pending} type="submit">
              Registrar recepción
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
