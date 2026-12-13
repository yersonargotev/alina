import { Button } from "@alina/ui/components/button";
import {
  FieldDescription,
  FieldGroup,
  FieldLegend,
  FieldSet,
} from "@alina/ui/components/field";
import { useState } from "react";

import { CheckField, ChoiceField, TextField } from "./fields";

export interface ItemConfiguration {
  canonicalUnit: "g" | "ml" | "unit";
  expiryAlertDays: number;
  expiryTracked: boolean;
  increment: string;
  lotTracked: boolean;
  lowStockThreshold: string;
  name: string;
  purchaseUnits: { name: string; factor: string }[];
}

const DEFAULT_ITEM: ItemConfiguration = {
  name: "",
  canonicalUnit: "g",
  increment: "0.001",
  lowStockThreshold: "0",
  lotTracked: false,
  expiryTracked: false,
  expiryAlertDays: 7,
  purchaseUnits: [{ name: "", factor: "1" }],
};

export function ItemForm({
  initial,
  pending,
  onSubmit,
  onCancel,
}: {
  initial?: ItemConfiguration;
  pending: boolean;
  onSubmit: (item: ItemConfiguration) => void;
  onCancel: () => void;
}) {
  const [form, setForm] = useState(initial ?? DEFAULT_ITEM);
  const [days, setDays] = useState(String(form.expiryAlertDays));
  const [units, setUnits] = useState(() =>
    form.purchaseUnits.map((unit) => ({ ...unit, key: crypto.randomUUID() }))
  );
  const update = <K extends keyof ItemConfiguration>(
    field: K,
    value: ItemConfiguration[K]
  ) => setForm((current) => ({ ...current, [field]: value }));
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit({
          ...form,
          expiryAlertDays: Number(days),
          purchaseUnits: units.map(({ name, factor }) => ({ name, factor })),
        });
      }}
    >
      <FieldGroup>
        <TextField
          label="Nombre"
          onChange={(value) => update("name", value)}
          value={form.name}
        />
        <ChoiceField
          disabled={Boolean(initial)}
          label="Unidad canónica"
          onChange={(value) => {
            if (value === "g" || value === "ml" || value === "unit") {
              update("canonicalUnit", value);
            }
          }}
          options={[
            { label: "Gramos (g)", value: "g" },
            { label: "Mililitros (ml)", value: "ml" },
            { label: "Unidades", value: "unit" },
          ]}
          value={form.canonicalUnit}
        />
        <TextField
          disabled={Boolean(initial)}
          label="Incremento permitido"
          onChange={(value) => update("increment", value)}
          value={form.increment}
        />
        <TextField
          label="Stock mínimo"
          onChange={(value) => update("lowStockThreshold", value)}
          value={form.lowStockThreshold}
        />
        <FieldDescription>
          Las cantidades se expresan en {form.canonicalUnit}. Usa punto decimal.
          La unidad y el incremento se conservan para proteger el historial.
        </FieldDescription>
        <FieldSet>
          <FieldLegend>Seguimiento</FieldLegend>
          <FieldGroup>
            <CheckField
              checked={form.lotTracked}
              disabled={Boolean(initial)}
              label="Controlar lotes"
              onChange={(value) => {
                setForm((current) => ({
                  ...current,
                  lotTracked: value,
                  expiryTracked: value && current.expiryTracked,
                }));
              }}
            />
            <CheckField
              checked={form.expiryTracked}
              disabled={Boolean(initial)}
              label="Controlar vencimientos"
              onChange={(value) => {
                setForm((current) => ({
                  ...current,
                  expiryTracked: value,
                  lotTracked: value || current.lotTracked,
                }));
              }}
            />
            <TextField
              label="Avisar vencimientos con días de anticipación"
              onChange={setDays}
              value={days}
            />
          </FieldGroup>
        </FieldSet>
        <FieldSet>
          <FieldLegend>Unidades de compra</FieldLegend>
          <FieldDescription>
            El factor indica cuántos {form.canonicalUnit} contiene una unidad
            del proveedor.
          </FieldDescription>
          <FieldGroup>
            {units.map((unit, index) => (
              <FieldSet key={unit.key}>
                <FieldGroup>
                  <TextField
                    label={`Nombre de unidad de compra ${index + 1}`}
                    onChange={(name) =>
                      setUnits((current) =>
                        current.map((entry) =>
                          entry.key === unit.key ? { ...entry, name } : entry
                        )
                      )
                    }
                    value={unit.name}
                  />
                  <TextField
                    label={`Factor de conversión ${index + 1}`}
                    onChange={(factor) =>
                      setUnits((current) =>
                        current.map((entry) =>
                          entry.key === unit.key ? { ...entry, factor } : entry
                        )
                      )
                    }
                    value={unit.factor}
                  />
                  {units.length > 1 ? (
                    <Button
                      onClick={() =>
                        setUnits((current) =>
                          current.filter((entry) => entry.key !== unit.key)
                        )
                      }
                      type="button"
                      variant="outline"
                    >
                      Quitar unidad {index + 1}
                    </Button>
                  ) : null}
                </FieldGroup>
              </FieldSet>
            ))}
            <Button
              onClick={() =>
                setUnits((current) => [
                  ...current,
                  { key: crypto.randomUUID(), name: "", factor: "1" },
                ])
              }
              type="button"
              variant="outline"
            >
              Añadir unidad de compra
            </Button>
          </FieldGroup>
        </FieldSet>
        <div className="flex flex-wrap gap-2">
          <Button disabled={pending} type="submit">
            {initial ? "Guardar cambios" : "Crear artículo"}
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
    </form>
  );
}
