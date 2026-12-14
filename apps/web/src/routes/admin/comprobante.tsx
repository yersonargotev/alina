import { Button } from "@alina/ui/components/button";
import { Input } from "@alina/ui/components/input";
import { Label } from "@alina/ui/components/label";
import { Page, PageHeader } from "@alina/ui/components/page";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import type { SubmitEvent } from "react";
import { toast } from "sonner";

import type { ReceiptSettings } from "@/components/receipt/receipt-ticket";
import { useTRPC } from "@/utils/trpc";

export const Route = createFileRoute("/admin/comprobante")({
  component: AdminComprobante,
});

const RECEIPT_SETTINGS_KEY = "receipt_settings";

const EMPTY_SETTINGS: ReceiptSettings = {
  address: "",
  businessName: "",
  footer: "",
  phone: "",
};

function AdminComprobante() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();

  const settingQuery = useQuery(
    trpc.settings.get.queryOptions({ key: RECEIPT_SETTINGS_KEY })
  );

  const [form, setForm] = useState<ReceiptSettings>(EMPTY_SETTINGS);
  const [hydrated, setHydrated] = useState(false);

  // Hydrate form once data arrives — but don't clobber user edits on refetch.
  useEffect(() => {
    if (!hydrated && settingQuery.data !== undefined) {
      const current =
        (settingQuery.data?.value as ReceiptSettings | null) ?? null;
      // oxlint-disable-next-line react/set-state-in-effect -- one-time hydration of the editable form from the loaded settings
      setForm(current ?? EMPTY_SETTINGS);
      setHydrated(true);
    }
  }, [settingQuery.data, hydrated]);

  const updateMutation = useMutation(
    trpc.settings.update.mutationOptions({
      onSuccess: () => {
        toast.success("Datos del comprobante guardados");
        void queryClient.invalidateQueries({
          queryKey: trpc.settings.get.queryKey({ key: RECEIPT_SETTINGS_KEY }),
        });
      },
      onError: (err) => {
        toast.error(
          `Error al guardar: ${err instanceof Error ? err.message : "desconocido"}`
        );
      },
    })
  );

  const handleSubmit = (e: SubmitEvent) => {
    e.preventDefault();
    updateMutation.mutate({
      key: RECEIPT_SETTINGS_KEY,
      value: {
        address: form.address?.trim() ?? "",
        businessName: form.businessName?.trim() ?? "",
        footer: form.footer?.trim() ?? "",
        phone: form.phone?.trim() ?? "",
      },
    });
  };

  return (
    <Page>
      <PageHeader
        description="Estos datos aparecerán impresos en el ticket de cada venta. El ticket está diseñado para impresoras térmicas de 80mm."
        title="Comprobante"
      />

      <section
        aria-labelledby="receipt-business-heading"
        className="bg-card ring-border rounded-surface flex max-w-2xl flex-col gap-5 p-5 shadow-sm ring-1 md:p-6"
      >
        <h2 className="text-lg font-semibold" id="receipt-business-heading">
          Datos del comercio
        </h2>
        <form className="space-y-4" onSubmit={handleSubmit}>
          <div className="grid gap-1.5">
            <Label htmlFor="receipt-business-name">Nombre del comercio</Label>
            <Input
              id="receipt-business-name"
              onChange={(e) =>
                setForm((prev) => ({ ...prev, businessName: e.target.value }))
              }
              placeholder="Restaurante Alina"
              value={form.businessName ?? ""}
            />
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="receipt-address">Dirección</Label>
            <Input
              id="receipt-address"
              onChange={(e) =>
                setForm((prev) => ({ ...prev, address: e.target.value }))
              }
              placeholder="Av. Siempre Viva 742"
              value={form.address ?? ""}
            />
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="receipt-phone">Teléfono</Label>
            <Input
              id="receipt-phone"
              onChange={(e) =>
                setForm((prev) => ({ ...prev, phone: e.target.value }))
              }
              placeholder="11-1234-5678"
              value={form.phone ?? ""}
            />
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="receipt-footer">Mensaje de pie</Label>
            <textarea
              className="border-input bg-card placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-ring/50 min-h-24 rounded-xl border px-4 py-3 text-base outline-none focus-visible:ring-2 md:text-sm"
              id="receipt-footer"
              onChange={(e) =>
                setForm((prev) => ({ ...prev, footer: e.target.value }))
              }
              placeholder="¡Gracias por su compra!"
              rows={3}
              value={form.footer ?? ""}
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button disabled={updateMutation.isPending} type="submit">
              {updateMutation.isPending ? "Guardando..." : "Guardar"}
            </Button>
          </div>
        </form>
      </section>
    </Page>
  );
}
