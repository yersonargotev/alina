import { useRealtimeTopic } from "@alina/realtime";
import { Button } from "@alina/ui/components/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@alina/ui/components/card";
import { StatusBadge } from "@alina/ui/components/pos/status-badge";
import { Separator } from "@alina/ui/components/separator";
import { CardGridSkeleton } from "@alina/ui/components/skeletons/card-grid-skeleton";
import { formatPrice } from "@alina/ui/lib/utils";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useRef, useState } from "react";
import { toast } from "sonner";

import { useTRPC } from "@/utils/trpc";

import {
  differenceText,
  formatShiftDateTime,
  parseCashToCents,
} from "./cierre.helpers";
import type { DifferenceKind } from "./cierre.helpers";

export const Route = createFileRoute("/caja/cierre")({
  component: CajaCierre,
});

interface ShiftSummary {
  cardSales: number;
  cashSales: number;
  expectedCash: number;
  orderCount: number;
  transferSales: number;
}

interface ShiftUser {
  name: string;
}

interface CurrentShift {
  id: string;
  notes: string | null;
  openedAt: Date | string;
  openedBy?: ShiftUser | null;
  openedById: string;
  openingCash: number;
}

interface HistoryEntry {
  difference: number;
  kind: DifferenceKind;
  shift: CurrentShift & {
    closedAt: Date | string | null;
    closedBy?: ShiftUser | null;
    closingCash: number | null;
    expectedCash: number | null;
    cashSales: number;
    orderCount: number;
  };
}

const differenceBadgeClass = (kind: DifferenceKind): string => {
  if (kind === "surplus") {
    return "bg-sky-500/10 text-sky-700 dark:text-sky-400";
  }
  if (kind === "shortage") {
    return "bg-destructive/10 text-destructive";
  }
  return "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400";
};

function getPreviewKind(diff: number | null): DifferenceKind | null {
  if (diff === null) {
    return null;
  }
  if (diff === 0) {
    return "exact";
  }
  return diff > 0 ? "surplus" : "shortage";
}

function CajaCierre() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();

  const currentQuery = useQuery(trpc.cashShifts.getCurrent.queryOptions());
  const historyQuery = useQuery(
    trpc.cashShifts.getHistory.queryOptions({ limit: 20 })
  );

  const currentKey = trpc.cashShifts.getCurrent.queryKey();
  const historyKey = trpc.cashShifts.getHistory.queryKey({ limit: 20 });

  useRealtimeTopic("order", () => {
    void queryClient.invalidateQueries({ queryKey: currentKey });
  });
  useRealtimeTopic("cash_shift", () => {
    void queryClient.invalidateQueries({ queryKey: currentKey });
    void queryClient.invalidateQueries({ queryKey: historyKey });
  });

  if (currentQuery.isLoading) {
    return (
      <div className="p-3 md:p-4">
        <CardGridSkeleton cards={3} />
      </div>
    );
  }

  if (currentQuery.error) {
    return (
      <div className="flex items-center justify-center p-8">
        <p className="text-destructive text-sm">
          Error al cargar el turno. Intente de nuevo.
        </p>
      </div>
    );
  }

  const current = currentQuery.data as {
    shift: CurrentShift;
    summary: ShiftSummary;
  } | null;
  const history = (historyQuery.data ?? []) as HistoryEntry[];

  return (
    <div className="space-y-4 p-3 md:p-4">
      <div className="flex flex-col gap-1">
        <h1 className="text-xl font-bold md:text-2xl">Cierre de caja</h1>
        <p className="text-muted-foreground text-sm">
          Turno actual, conteo de efectivo e historial de arqueos.
        </p>
      </div>

      {current ? (
        <OpenShiftPanel
          onClosed={() => {
            void queryClient.invalidateQueries({ queryKey: currentKey });
            void queryClient.invalidateQueries({ queryKey: historyKey });
          }}
          shift={current.shift}
          summary={current.summary}
        />
      ) : (
        <OpenShiftForm
          onOpened={() => {
            void queryClient.invalidateQueries({ queryKey: currentKey });
          }}
        />
      )}

      <HistoryPanel entries={history} isLoading={historyQuery.isLoading} />
    </div>
  );
}

function OpenShiftForm({ onOpened }: { onOpened: () => void }) {
  const trpc = useTRPC();
  const openingCashRef = useRef<HTMLInputElement>(null);
  const notesRef = useRef<HTMLInputElement>(null);

  const openShift = useMutation(
    trpc.cashShifts.open.mutationOptions({
      onSuccess: () => {
        toast.success("Turno abierto");
        onOpened();
      },
      onError: (err) => {
        toast.error(`No se pudo abrir el turno: ${err.message}`);
      },
    })
  );

  const handleOpen = () => {
    const cents = parseCashToCents(openingCashRef.current?.value ?? "");
    if (cents === null) {
      toast.error("Ingrese un fondo inicial válido");
      return;
    }
    const notes = notesRef.current?.value.trim() ?? "";
    openShift.mutate({
      openingCash: cents,
      ...(notes ? { notes } : {}),
    });
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Abrir turno</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-3 sm:grid-cols-2">
        <div className="grid gap-1.5">
          <label className="text-sm font-medium" htmlFor="cierre-opening-cash">
            Fondo inicial (efectivo en caja)
          </label>
          <input
            className="bg-background focus-visible:ring-ring h-10 rounded-md border px-3 text-sm focus-visible:ring-2 focus-visible:outline-none"
            id="cierre-opening-cash"
            inputMode="decimal"
            placeholder="0.00"
            ref={openingCashRef}
            type="text"
          />
        </div>
        <div className="grid gap-1.5">
          <label className="text-sm font-medium" htmlFor="cierre-open-notes">
            Notas (opcional)
          </label>
          <input
            className="bg-background focus-visible:ring-ring h-10 rounded-md border px-3 text-sm focus-visible:ring-2 focus-visible:outline-none"
            id="cierre-open-notes"
            placeholder="Ej. turno matutino"
            ref={notesRef}
            type="text"
          />
        </div>
        <div className="sm:col-span-2">
          <Button disabled={openShift.isPending} onClick={handleOpen}>
            {openShift.isPending ? "Abriendo..." : "Abrir turno"}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

function OpenShiftPanel({
  onClosed,
  shift,
  summary,
}: {
  onClosed: () => void;
  shift: CurrentShift;
  summary: ShiftSummary;
}) {
  const trpc = useTRPC();
  const countedRef = useRef<HTMLInputElement>(null);
  const notesRef = useRef<HTMLInputElement>(null);
  // Live difference preview mirrors the counted input. Uncontrolled input
  // keeps the value readable at submit time; the mirror only drives the badge.
  const [previewCents, setPreviewCents] = useState<number | null>(null);

  const closeShift = useMutation(
    // oxlint-disable-next-line react/refs -- refs are only read inside the onSuccess callback, never during render
    trpc.cashShifts.close.mutationOptions({
      onSuccess: (result) => {
        const typed = result as { difference: number; kind: DifferenceKind };
        const abs = formatPrice(Math.abs(typed.difference));
        if (typed.kind === "exact") {
          toast.success("Turno cerrado sin diferencias");
        } else if (typed.kind === "surplus") {
          toast.success(`Turno cerrado con sobrante de $${abs}`);
        } else {
          toast.warning(`Turno cerrado con faltante de $${abs}`);
        }
        if (countedRef.current) {
          countedRef.current.value = "";
        }
        if (notesRef.current) {
          notesRef.current.value = "";
        }
        setPreviewCents(null);
        onClosed();
      },
      onError: (err) => {
        toast.error(`No se pudo cerrar el turno: ${err.message}`);
      },
    })
  );

  const handleClose = () => {
    const cents = parseCashToCents(countedRef.current?.value ?? "");
    if (cents === null) {
      toast.error("Ingrese un conteo válido");
      return;
    }
    const notes = notesRef.current?.value.trim() ?? "";
    closeShift.mutate({
      closingCash: cents,
      ...(notes ? { notes } : {}),
    });
  };

  const previewDiff =
    previewCents === null ? null : previewCents - summary.expectedCash;
  const previewKind = getPreviewKind(previewDiff);

  const stats = [
    { label: "Fondo inicial", value: shift.openingCash },
    { label: "Ventas en efectivo", value: summary.cashSales },
    { label: "Ventas con tarjeta", value: summary.cardSales },
    { label: "Ventas por transferencia", value: summary.transferSales },
  ];

  return (
    <div className="space-y-4">
      <Card className="border-emerald-500/30">
        <CardHeader>
          <div className="flex items-center justify-between gap-2">
            <CardTitle className="text-base">
              Turno abierto · {formatShiftDateTime(shift.openedAt)}
            </CardTitle>
            <StatusBadge status="in_progress" variant="order" />
          </div>
          <p className="text-muted-foreground text-xs">
            Abierto por {shift.openedBy?.name ?? "—"}
            {shift.notes ? ` · ${shift.notes}` : ""} · {summary.orderCount}{" "}
            órdenes cobradas
          </p>
        </CardHeader>
        <CardContent>
          <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {stats.map((stat) => (
              <div className="rounded-md border px-3 py-2" key={stat.label}>
                <dt className="text-muted-foreground text-xs">{stat.label}</dt>
                <dd className="text-lg font-bold">
                  ${formatPrice(stat.value)}
                </dd>
              </div>
            ))}
          </dl>
          <div className="mt-3 rounded-md bg-emerald-500/10 px-3 py-2 text-emerald-700 dark:text-emerald-400">
            <span className="text-xs">Efectivo esperado en caja</span>
            <p className="text-2xl font-bold">
              ${formatPrice(summary.expectedCash)}
            </p>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Cerrar turno</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-2">
          <div className="grid gap-1.5">
            <label className="text-sm font-medium" htmlFor="cierre-counted">
              Conteo de efectivo
            </label>
            <input
              className="bg-background focus-visible:ring-ring h-10 rounded-md border px-3 text-sm focus-visible:ring-2 focus-visible:outline-none"
              id="cierre-counted"
              inputMode="decimal"
              onChange={(e) =>
                setPreviewCents(parseCashToCents(e.target.value))
              }
              placeholder="0.00"
              ref={countedRef}
              type="text"
            />
          </div>
          <div className="grid gap-1.5">
            <label className="text-sm font-medium" htmlFor="cierre-close-notes">
              Notas de cierre (opcional)
            </label>
            <input
              className="bg-background focus-visible:ring-ring h-10 rounded-md border px-3 text-sm focus-visible:ring-2 focus-visible:outline-none"
              id="cierre-close-notes"
              placeholder="Ej. faltante por..."
              ref={notesRef}
              type="text"
            />
          </div>
          {previewKind ? (
            <div className="sm:col-span-2">
              <span
                className={`inline-flex items-center rounded-full px-3 py-1 text-sm font-medium ${differenceBadgeClass(previewKind)}`}
              >
                {differenceText(previewKind)}
                {previewDiff !== 0 && previewDiff !== null
                  ? ` de $${formatPrice(Math.abs(previewDiff))}`
                  : ""}
              </span>
            </div>
          ) : null}
          <div className="sm:col-span-2">
            <Button
              disabled={closeShift.isPending}
              onClick={handleClose}
              variant={previewKind === "shortage" ? "destructive" : "default"}
            >
              {closeShift.isPending ? "Cerrando..." : "Cerrar turno"}
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

function HistoryPanel({
  entries,
  isLoading,
}: {
  entries: HistoryEntry[];
  isLoading: boolean;
}) {
  if (isLoading) {
    return (
      <Card>
        <CardContent className="text-muted-foreground py-8 text-center text-sm">
          Cargando historial...
        </CardContent>
      </Card>
    );
  }

  if (entries.length === 0) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Historial de cierres</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-muted-foreground py-4 text-center text-sm">
            Aún no hay turnos cerrados.
          </p>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Historial de cierres</CardTitle>
      </CardHeader>
      <CardContent className="p-0">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-muted/50 border-b">
                <th className="px-4 py-3 text-left font-medium">Apertura</th>
                <th className="px-4 py-3 text-left font-medium">Cierre</th>
                <th className="px-4 py-3 text-right font-medium">Órdenes</th>
                <th className="px-4 py-3 text-right font-medium">Esperado</th>
                <th className="px-4 py-3 text-right font-medium">Contado</th>
                <th className="px-4 py-3 text-right font-medium">Diferencia</th>
              </tr>
            </thead>
            <tbody>
              {entries.map(({ difference, kind, shift }) => (
                <tr
                  className="hover:bg-muted/30 border-b transition-colors last:border-0"
                  key={shift.id}
                >
                  <td className="px-4 py-3">
                    {formatShiftDateTime(shift.openedAt)}
                    <span className="text-muted-foreground block text-xs">
                      {shift.openedBy?.name ?? "—"}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    {shift.closedAt ? formatShiftDateTime(shift.closedAt) : "—"}
                    <span className="text-muted-foreground block text-xs">
                      {shift.closedBy?.name ?? "—"}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right">{shift.orderCount}</td>
                  <td className="px-4 py-3 text-right">
                    ${formatPrice(shift.expectedCash ?? 0)}
                  </td>
                  <td className="px-4 py-3 text-right">
                    ${formatPrice(shift.closingCash ?? 0)}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <span
                      className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${differenceBadgeClass(kind)}`}
                    >
                      {difference === 0
                        ? differenceText(kind)
                        : `${difference > 0 ? "+" : "−"}$${formatPrice(Math.abs(difference))}`}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Separator />
        <p className="text-muted-foreground px-4 py-3 text-xs">
          El esperado se calcula como fondo inicial + ventas en efectivo del
          turno.
        </p>
      </CardContent>
    </Card>
  );
}
